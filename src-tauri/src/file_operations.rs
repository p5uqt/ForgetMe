use crate::{security::*, settings::*};
use anyhow::Result;
use rusqlite::Connection;
use std::{fs::File, path::PathBuf, process::Command};
pub fn checked(
    c: &Connection,
    s: &Settings,
    x: &Paths,
    id: i64,
) -> Result<(PathBuf, File, String)> {
    let (raw, st): (Vec<u8>, String) =
        c.query_row("select path,stamp from files where id=?", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    let p = path(&raw);
    let f = verify(&p, &st, s, x)?;
    Ok((p, f, st))
}
pub fn open_location(c: &Connection, s: &Settings, x: &Paths, id: i64, mode: &str) -> Result<()> {
    let p = if mode == "folder" {
        let raw: Vec<u8> = c.query_row("select path from directories where id=?", [id], |r| {
            r.get(0)
        })?;
        let p = path(&raw);
        anyhow::ensure!(
            allowed(&p, s, x) && s.roots.iter().any(|r| p.starts_with(r)),
            "Protected"
        );
        open_safe(&p, true)?;
        p
    } else {
        let (p, _, _) = checked(c, s, x, id)?;
        if mode == "file" {
            p
        } else {
            p.parent().unwrap().to_owned()
        }
    };
    anyhow::ensure!(
        Command::new("/usr/bin/xdg-open").arg(p).status()?.success(),
        "xdg-open failed"
    );
    Ok(())
}
