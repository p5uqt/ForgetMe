use crate::{scanner::Control, security::*, thumbnail_generator::media};
use anyhow::Result;
use rusqlite::{params, Connection};
pub fn dhash(p: &[u8]) -> u64 {
    p.as_chunks::<9>()
        .0
        .iter()
        .flat_map(|r| r.windows(2))
        .fold(0, |h, v| (h << 1) | u64::from(v[0] > v[1]))
}
pub fn find(c: &Connection, ctl: &Control) -> Result<()> {
    let n = c.query_row("select count(*) from files where kind='image'", [], |r| {
        r.get(0)
    })?;
    ctl.stage("similar", n);
    c.execute_batch("create temp table buckets(b integer,h text,file integer);create index bucket on buckets(b);")?;
    let mut stmt=c.prepare("select id,path,f.stamp,visual from files f left join checksums on id=file where kind='image' and copies=0")?;
    let mut read = stmt.query([])?;
    while let Some(r) = read.next()? {
        ctl.check()?;
        ctl.tick(1);
        let id: i64 = r.get(0)?;
        let stamp0: String = r.get(2)?;
        let h = if let Some(hex) = r.get::<_, Option<String>>(3)? {
            u64::from_str_radix(&hex, 16)?
        } else {
            let Ok(f) = open_safe(&path(&r.get::<_, Vec<u8>>(1)?), false) else {
                continue;
            };
            if stamp(&f.metadata()?) != stamp0 {
                continue;
            }
            let Ok(data) = media(
                &f,
                &[
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=9:8,format=gray",
                    "-f",
                    "rawvideo",
                    "pipe:1",
                ],
                72,
            ) else {
                ctl.progress.lock().unwrap().errors += 1;
                continue;
            };
            if data.len() != 72 {
                continue;
            }
            let hash = dhash(&data);
            c.execute("insert into checksums(file,stamp,visual) values(?,?,?) on conflict(file) do update set visual=excluded.visual",params![id,stamp0,format!("{hash:x}")])?;
            hash
        };
        let mut matched = false;
        for i in 0..4 {
            let b = ((h >> (i * 16)) & 65535) + (i << 16);
            let mut query = c.prepare_cached("select h,file from buckets where b=? limit 256")?;
            let mut cursor = query.query([b as i64])?;
            while let Some(row) = cursor.next()? {
                let prev = u64::from_str_radix(&row.get::<_, String>(0)?, 16)?;
                if (h ^ prev).count_ones() <= 5 {
                    let file: i64 = row.get(1)?;
                    c.execute(
                        "insert or ignore into similar values(?,?)",
                        params![file, file.to_string()],
                    )?;
                    c.execute(
                        "insert or ignore into similar select ?,cluster from similar where file=?",
                        params![id, file],
                    )?;
                    matched = true;
                    break;
                }
            }
            if matched {
                break;
            }
        }
        if !matched {
            for i in 0..4 {
                let b = ((h >> (i * 16)) & 65535) + (i << 16);
                c.execute(
                    "insert into buckets values(?,?,?)",
                    params![b as i64, format!("{h:x}"), id],
                )?;
            }
        }
    }
    Ok(())
}
