use crate::{database::*, recommendations::*, settings::Settings};
use anyhow::Result;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::{collections::HashSet, os::unix::fs::MetadataExt};
pub fn disks(s: &Settings) -> (u64, u64, Vec<String>) {
    let mut ids = HashSet::new();
    let (mut total, mut free) = (0, 0);
    for p in &s.roots {
        if let (Ok(m), Ok(v)) = (std::fs::metadata(p), rustix::fs::statvfs(p.as_str())) {
            if ids.insert(m.dev().to_string()) {
                total += v.f_blocks * v.f_frsize;
                free += v.f_bavail * v.f_frsize
            }
        }
    }
    (total, free, ids.into_iter().collect())
}
fn kinds(c: &Connection) -> Result<Vec<Value>> {
    rows(
        c,
        "select kind,count(*) n,sum(size) bytes from files group by kind order by bytes desc",
        [],
    )
}
pub fn record(c: &Connection, s: &Settings, scope: &str) -> Result<()> {
    let (total, free, _) = disks(s);
    c.execute("insert into statistics(at,capacity,free,downloads,groups_json,scope) values(?,?,?,(select coalesce(sum(size),0) from files where download=1),?,?)",params![now(),total,free,serde_json::to_string(&kinds(c)?)?,scope])?;
    Ok(())
}
pub fn stats(c: &Connection, s: &Settings, v: &Value) -> Result<Value> {
    let days = v["days"].as_i64().unwrap_or(30).clamp(0, 3650);
    let since = if days == 0 { 0 } else { now() - days * 86400 };
    let scope = serde_json::to_string(&s.roots)?;
    let (total, free, devices) = disks(s);
    let mut out=one(c,"select count(*) n,coalesce(sum(size),0) bytes,coalesce(sum(allocated),0) allocated,count(*) filter(where score>=50) forgotten,count(*) filter(where download=1 and modified<unixepoch()-31536000) oldDownloads,coalesce(sum(iif(download=1 and modified<unixepoch()-31536000,size,0)),0) downloadBytes from files",[])?;
    out["disks"] = json!({"total":total,"free":free,"devices":devices});
    out["kinds"] = json!(kinds(c)?);
    out["duplicates"]=one(c,"select coalesce(sum(n-1),0) n,coalesce(sum(possible),0) bytes from (select count(*) n,sum(iif(links=1,allocated,0))-max(iif(links=1,allocated,0)) possible from files join duplicates on id=file group by hash)",[])?;
    out["dirs"] = json!(rows(
        c,
        "select id,display,size from directories order by size desc limit 8",
        []
    )?);
    out["recent"] = list(
        c,
        &json!({"filters":{"collection":"forgotten","sort":"discovered"},"limit":5}),
    )?["items"]
        .take();
    out["daily"]=one(c,&format!("select {COLS}{JOIN} where score>=50 and {ELIGIBLE} order by (f.id * 1103515245 + (unixepoch()/86400)*123456789)%2147483647 limit 1"),[])?;
    out["history"] = json!(rows(
        c,
        "select id,action,path,at,size,undone from history where at>=? order by id desc limit 6",
        [since]
    )?);
    out["actions"]=one(c,"select count(*) filter(where action in ('keep','later','favorite','pending','capsule')) seen,count(*) filter(where action='keep') kept,count(*) filter(where action='trash') trashed,coalesce(sum(iif(action='trash',size,0)),0) bytes from history where at>=? and undone=0",[since])?;
    out["sessions"] = one(
        c,
        "select count(*) n,coalesce(sum(seconds),0) seconds from sessions where started>=?",
        [since],
    )?;
    out["samples"]=json!(rows(c,"select at,capacity,free,downloads,groups_json from statistics where scope=? and at>=? and capacity>0 order by at desc,id desc limit 1500",params![scope,since])?);
    out["arrivals"]=json!(rows(c,"select month,sum(n) n from arrivals where scope=? group by month order by month desc limit 12",[&scope])?);
    out["months"]=json!(rows(c,"select strftime('%Y-%m',modified,'unixepoch','localtime') month,count(*) n,sum(size) bytes from files group by month order by month desc limit 1200",[])?);
    out["ages"]=json!(rows(c,"select case when modified>unixepoch()-2592000 then 0 when modified>unixepoch()-15552000 then 1 when modified>unixepoch()-31536000 then 2 when modified>unixepoch()-94608000 then 3 else 4 end bucket,count(*) n from files group by bucket",[])?);
    out["last"] = one(c, "select * from scans order by id desc limit 1", [])?;
    Ok(out)
}
pub fn map(c: &Connection, v: &Value) -> Result<Value> {
    let mut id = v["id"].as_i64();
    if id.is_none() && v["roots"] != true {
        id = c.query_row(
            "select case when count(*)=1 then min(id) end from directories where parent is null",
            [],
            |r| r.get(0),
        )?;
    }
    let offset = v["offset"].as_u64().unwrap_or(0);
    let mut entries=rows(c,&format!("select id,display,size,'folder' kind from directories where parent is ?1 union all select id,display,size,kind from files where dir=?1 order by size desc limit 301 offset {offset}"),[id])?;
    // Fetch a bounded second ring. Never serialize an entire subtree to the webview.
    for entry in entries
        .iter_mut()
        .take(60)
        .filter(|e| e["kind"] == "folder")
    {
        let parent = entry["id"].as_i64();
        let mut children=rows(c,"select id,display,size,'folder' kind from directories where parent=?1 union all select id,display,size,kind from files where dir=?1 order by size desc limit 16",[parent])?;
        let rest = entry["size"].as_i64().unwrap_or(0)
            - children
                .iter()
                .filter_map(|e| e["size"].as_i64())
                .sum::<i64>();
        if rest > 0 {
            children.push(json!({"id":parent,"display":"…","size":rest,"kind":"folder"}));
        }
        entry["children"] = json!(children);
    }
    let total: i64 = c.query_row(
        "select coalesce(sum(size),0) from directories where parent is null",
        [],
        |r| r.get(0),
    )?;
    let crumbs=rows(c,"with recursive chain(id,parent,display,size) as(select id,parent,display,size from directories where id=? union all select d.id,d.parent,d.display,d.size from directories d join chain on d.id=chain.parent) select * from chain order by id",[id])?;
    Ok(json!({"entries":entries,"crumbs":crumbs,"total":total}))
}
