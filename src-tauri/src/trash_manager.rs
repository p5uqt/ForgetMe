use crate::{
    duplicate_finder::equal, file_operations::checked, history::has_survivor, security::*,
    settings::*,
};
use anyhow::{ensure, Result};
use rusqlite::{params, Connection};
use rustix::fs::{openat, renameat_with, unlinkat, AtFlags, Mode, OFlags, RenameFlags};
use std::{
    fs::{self, File},
    io::Write,
    os::unix::fs::{DirBuilderExt, MetadataExt},
    path::Path,
};
fn folders(x: &Paths) -> Result<(File, File)> {
    for p in [&x.trash, &x.trash.join("files"), &x.trash.join("info")] {
        if !p.exists() {
            fs::DirBuilder::new().mode(0o700).create(p)?
        }
        let m = open_safe(p, true)?.metadata()?;
        ensure!(
            m.uid() == rustix::process::getuid().as_raw() && m.mode() & 0o022 == 0,
            "Unsafe trash directory"
        );
    }
    Ok((
        open_safe(&x.trash.join("files"), true)?,
        open_safe(&x.trash.join("info"), true)?,
    ))
}
fn encode(p: &Path) -> String {
    raw(p)
        .iter()
        .map(|&b| {
            if b.is_ascii_alphanumeric() || b"/-_.~".contains(&b) {
                char::from(b).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
pub fn send(c: &mut Connection, s: &Settings, x: &Paths, id: i64) -> Result<()> {
    let tx = c.transaction()?;
    ensure!(
        tx.query_row(
            "select exists(select 1 from decisions where file=? and action='pending')",
            [id],
            |r| r.get::<_, bool>(0)
        )?,
        "Not queued"
    );
    ensure!(has_survivor(&tx, id)?, "Last copy");
    let (p, f, expected) = checked(&tx, s, x, id)?;
    ensure!(f.metadata()?.nlink() == 1, "Hard link");
    let other:Option<i64>=tx.query_row("select min(h.file) from duplicates h left join decisions d using(file) where hash=(select hash from duplicates where file=?1) and h.file<>?1 and coalesce(action,'')<>'pending'",[id],|r|r.get(0))?;
    if let Some(peer) = other {
        let (_, b, st) = checked(&tx, s, x, peer)?;
        ensure!(
            equal(&f, &b)? && stamp(&b.metadata()?) == st,
            "Copies differ"
        );
        checked(&tx, s, x, peer)?;
    }
    let (files, info) = folders(x)?;
    let parent = open_safe(p.parent().unwrap(), true)?;
    ensure!(
        files.metadata()?.dev() == f.metadata()?.dev(),
        "No supported trash on this volume"
    );
    let token = format!(
        "forgetme-{}-{}-{}",
        id,
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
    );
    let meta = format!("{token}.trashinfo");
    let mut desc = File::from(openat(
        &info,
        meta.as_str(),
        OFlags::CREATE | OFlags::EXCL | OFlags::WRONLY | OFlags::NOFOLLOW,
        Mode::from_raw_mode(0o600),
    )?);
    let result = (|| -> Result<()> {
        writeln!(
            desc,
            "[Trash Info]\nPath={}\nDeletionDate={}",
            encode(&p),
            chrono::Local::now().format("%Y-%m-%dT%H:%M:%S")
        )?;
        desc.sync_all()?;
        verify(&p, &expected, s, x)?;
        let name = p.file_name().unwrap();
        let src = File::from(openat(
            &parent,
            name,
            OFlags::PATH | OFlags::NOFOLLOW,
            Mode::empty(),
        )?);
        ensure!(stamp(&src.metadata()?) == expected, "File changed");
        renameat_with(
            &parent,
            name,
            &files,
            token.as_str(),
            RenameFlags::NOREPLACE,
        )?;
        Ok(())
    })();
    if let Err(e) = result {
        let _ = unlinkat(&info, meta.as_str(), AtFlags::empty());
        return Err(e);
    }
    tx.execute("insert into history(at,action,file,path,size,kind,token,stamp,raw) select unixepoch(),'trash',id,display,size,kind,?,?,path from files where id=?",params![token,stamp(&f.metadata()?),id])?;
    tx.execute("with recursive chain(id) as(select dir from files where id=?1 union all select parent from directories join chain using(id)) update directories set size=size-(select size from files where id=?1) where id in chain",[id])?;
    tx.execute("update files set copies=max(0,copies-1) where id in(select file from duplicates where hash=(select hash from duplicates where file=?))",[id])?;
    for table in ["duplicates", "checksums", "decisions", "queue", "similar"] {
        tx.execute(&format!("delete from {table} where file=?"), [id])?;
    }
    tx.execute("delete from files where id=?", [id])?;
    tx.execute(
        "delete from duplicates where file in(select id from files where copies=0)",
        [],
    )?;
    tx.commit()?;
    Ok(())
}
pub fn restore(c: &mut Connection, s: &Settings, x: &Paths, id: i64) -> Result<()> {
    let tx = c.transaction()?;
    let (token, st, bytes): (String, String, Vec<u8>) = tx.query_row(
        "select token,stamp,raw from history where id=? and action='trash'",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let p = path(&bytes);
    ensure!(
        token.starts_with("forgetme-")
            && !token.contains('/')
            && allowed(&p, s, x)
            && s.roots.iter().any(|r| p.starts_with(r)),
        "Protected"
    );
    let (files, info) = folders(x)?;
    let parent = open_safe(p.parent().unwrap(), true)?;
    let f = open_safe(&x.trash.join("files").join(&token), false)?;
    ensure!(stamp(&f.metadata()?) == st, "Changed");
    renameat_with(
        &files,
        token.as_str(),
        parent,
        p.file_name().unwrap(),
        RenameFlags::NOREPLACE,
    )?;
    let _ = unlinkat(
        info,
        format!("{token}.trashinfo").as_str(),
        AtFlags::empty(),
    );
    tx.execute("update history set token=null where id=?", [id])?;
    tx.execute("insert into history(at,action,path,size,kind) select unixepoch(),'restore',path,size,kind from history where id=?",[id])?;
    tx.commit()?;
    Ok(())
}
