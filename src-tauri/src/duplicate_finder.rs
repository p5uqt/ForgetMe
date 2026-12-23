use crate::{scanner::Control, security::*, settings::Settings};
use anyhow::{ensure, Result};
use rayon::prelude::*;
use rusqlite::{params, Connection};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    time::Duration,
};
fn digest(data: &[u8], expected: &str, full: bool, ctl: &Control, s: &Settings) -> Result<String> {
    let mut file = open_safe(&path(data), false)?;
    let m = file.metadata()?;
    ensure!(stamp(&m) == expected, "Changed");
    let mut h = blake3::Hasher::new();
    let mut buf = [0; 65536];
    if full {
        let mut blocks = 0;
        loop {
            ctl.check()?;
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
            blocks += 1;
            if blocks % 16 == 0 && (s.eco || s.delay > 0) {
                std::thread::sleep(Duration::from_millis(s.delay.max(5)))
            }
        }
    } else {
        let end = m.len().saturating_sub(4096);
        for pos in [0, end / 2, end] {
            file.seek(SeekFrom::Start(pos))?;
            let n = m.len().min(4096) as usize;
            file.read_exact(&mut buf[..n])?;
            h.update(&buf[..n]);
        }
    }
    ensure!(stamp(&file.metadata()?) == expected, "Changed");
    Ok(h.finalize().to_hex().to_string())
}
pub fn find(c: &Connection, s: &Settings, ctl: &Control) -> Result<()> {
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(if s.eco { 1 } else { s.workers })
        .build()?;
    c.execute_batch("create temp table candidates(file integer primary key);
 insert into candidates select min(id) from files where size>0 and size in(select size from files group by size having count(distinct identity)>1) group by identity;
 delete from checksums where not exists(select 1 from files where id=file and files.stamp=checksums.stamp);")?;
    for full in [false, true] {
        if full {
            c.execute_batch("create temp table matching(file integer primary key);
             insert into matching select file from candidates join checksums using(file) where sample in
             (select sample from checksums join candidates using(file) group by sample having count(*)>1) and hash is null;")?;
        }
        let filter = if full {
            "a.file in (select file from matching)"
        } else {
            "sample is null"
        };
        let from=format!(" from candidates a join files f on f.id=a.file left join checksums h on h.file=f.id where {filter}");
        let count = c.query_row(&format!("select count(*){from}"), [], |r| r.get(0))?;
        ctl.stage(if full { "hash" } else { "sample" }, count);
        let mut stmt = c.prepare(&format!(
            "select f.id,path,f.stamp{from} and a.file>? order by a.file limit 128"
        ))?;
        let mut last = 0;
        loop {
            ctl.check()?;
            let items = stmt
                .query_map([last], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, Vec<u8>>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            if items.is_empty() {
                break;
            }
            let results = pool.install(|| {
                items
                    .par_iter()
                    .map(|(_, p, st)| digest(p, st, full, ctl, s))
                    .collect::<Vec<_>>()
            });
            for ((id, _, st), res) in items.into_iter().zip(results) {
                last = id;
                ctl.check()?;
                ctl.tick(1);
                if let Ok(hash) = res {
                    if full {
                        c.prepare_cached("update checksums set hash=? where file=?")?
                            .execute(params![hash, id])?;
                    } else {
                        c.prepare_cached("insert into checksums(file,stamp,sample) values(?,?,?) on conflict(file) do update set sample=excluded.sample")?.execute(params![id,st,hash])?;
                    }
                } else {
                    ctl.progress.lock().unwrap().errors += 1
                }
            }
        }
    }
    c.execute_batch("insert into duplicates select file,hash from candidates join checksums using(file) where hash in(select hash from candidates join checksums using(file) where hash is not null group by hash having count(*)>1);drop table candidates;")?;
    Ok(())
}
pub fn equal(mut a: &File, mut b: &File) -> Result<bool> {
    let mut left = a.metadata()?.len();
    if left != b.metadata()?.len() {
        return Ok(false);
    }
    let mut x = [0; 65536];
    let mut y = [0; 65536];
    while left > 0 {
        let n = left.min(x.len() as u64) as usize;
        a.read_exact(&mut x[..n])?;
        b.read_exact(&mut y[..n])?;
        if x[..n] != y[..n] {
            return Ok(false);
        }
        left -= n as u64;
    }
    Ok(true)
}
