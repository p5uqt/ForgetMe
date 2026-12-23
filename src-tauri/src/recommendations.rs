use crate::database::{now, one, rows};
use anyhow::Result;
use rusqlite::{params_from_iter, types::Value as Sql, Connection};
use serde_json::{json, Value};
pub const JOIN: &str =
    " from files f left join decisions d on f.id=d.file left join duplicates h on h.file=f.id ";
pub const COLS:&str="f.id,f.display,f.name,f.dir,f.ext,f.kind,f.size,f.allocated,f.links,f.modified,f.created,f.accessed,f.score,f.factors,f.copies,d.action,d.until,h.hash,f.version";
pub const ELIGIBLE: &str =
    "(d.action is null or (d.action in('keep','later','capsule') and d.until<=unixepoch()))";
pub fn filter(q: &Value) -> (String, Vec<Sql>) {
    let collection = q["collection"].as_str().unwrap_or("");
    let expr=match collection {
 "forgotten"=>"f.score>=50",
        "large"=>"f.size>=104857600",
        "downloads"=>"download=1",
        "oldDownloads"=>"download=1 and modified<unixepoch()-31536000",
 "archives"=>"kind='archive' and modified<unixepoch()-15552000",
        "installers"=>"ext in('exe','msi','deb','rpm','appimage','apk','dmg','pkg') or name like '%.pkg.tar.%'",
 "iso"=>"ext='iso'",
        "screens"=>"name like '%screenshot%' or name like '%Снимок%' or name like '%Знімок%' or name like '%скриншот%'",
 "videos"=>"kind='video' and modified<unixepoch()-15552000",
        "versions"=>"version in(select version from files where version is not null group by version having count(*)>1)",
 "zero"=>"size=0",
        "backup"=>"ext in('bak','backup','old','bkp') and modified<unixepoch()-15552000",
        "partial"=>"ext in('part','crdownload','partial')",
 "build"=>"build>0",
        "temp"=>"temp=1",
        "noext"=>"ext=''",
        "favorite"=>"action='favorite'",
        "pending"=>"action='pending'",
        "capsule"=>"action='capsule'",
 "duplicates"=>"copies>0",
        "eligible"=>ELIGIBLE,"queue"=>"f.id in(select file from queue)",_=>"1"};
    let mut sql = format!("({expr})");
    let mut args = vec![];
    for (k, col) in [
        ("kind", "f.kind"),
        ("ext", "f.ext"),
        ("disk", "f.disk"),
        ("root", "f.root"),
        ("action", "d.action"),
        ("hash", "h.hash"),
        ("version", "f.version"),
        ("cluster", "(select cluster from similar where file=f.id)"),
    ] {
        if let Some(v) = q[k].as_str().filter(|s| !s.is_empty()) {
            sql += &format!(" and {col}=?");
            args.push(Sql::Text(v.into()));
        }
    }
    for (k, col) in [
        ("min", "size>="),
        ("max", "size<="),
        ("score", "score>="),
        ("before", "modified<"),
        ("after", "modified>="),
        ("dir", "dir="),
        ("age", "modified<="),
    ] {
        if let Some(v) = q[k].as_i64() {
            sql += &format!(" and {col}?");
            args.push(Sql::Integer(if k == "age" {
                now() - v.clamp(0, 36500) * 86400
            } else {
                v
            }));
        }
    }
    if let Some(folder) = q["folder"].as_str().filter(|v| !v.is_empty()) {
        sql += " and instr(f.display,?)=1";
        args.push(Sql::Text(format!("{}/", folder.trim_end_matches('/'))));
    }
    if let Some(v) = q["q"].as_str().filter(|s| !s.is_empty()) {
        sql += " and instr(fold(display),?)>0";
        args.push(Sql::Text(v.to_lowercase()));
    }
    (sql, args)
}
pub fn list(c: &Connection, v: &Value) -> Result<Value> {
    let q = &v["filters"];
    if q["collection"] == "queue" && q["sort"] == "position" {
        let items=rows(c,&format!("select {COLS}{JOIN} join (select file,position from queue order by position limit 3) q on q.file=f.id order by q.position"),[])?;
        return Ok(json!({"items":items}));
    }
    let (expr, args) = filter(q);
    let order = match q["sort"].as_str().unwrap_or("") {
        "size" => "size desc",
        "new" => "modified desc",
        "discovered" => "first_seen desc,f.id desc",
        "old" => "modified",
        "name" => "name",
        "version" => "version,modified",
        "position" => "(select position from queue where file=f.id)",
        _ => "score desc,size desc",
    };
    let limit = v["limit"].as_u64().unwrap_or(80).clamp(1, 200);
    let offset = v["offset"].as_u64().unwrap_or(0);
    let base = format!("{JOIN} where {expr}");
    let mut result = one(
        c,
        &format!("select count(*) count,coalesce(sum(size),0) bytes{base}"),
        params_from_iter(&args),
    )?;
    result["items"] = json!(rows(
        c,
        &format!("select {COLS}{base} order by {order},f.id limit {limit} offset {offset}"),
        params_from_iter(args)
    )?);
    Ok(result)
}
pub fn groups(c: &Connection, v: &Value) -> Result<Value> {
    let offset = v["offset"].as_u64().unwrap_or(0);
    let (from, key) = match v["mode"].as_str() {
        Some("similar") => ("files f join similar s on f.id=s.file", "cluster"),
        Some("versions") => ("files f", "version"),
        _ => ("files f join duplicates h on f.id=h.file", "hash"),
    };
    let mut data=rows(c,&format!("select {key} as key,count(*) n,sum(size) bytes,max(size) largest, min(modified) oldest,max(modified) newest,sum(iif(links=1,allocated,0))-max(iif(links=1,allocated,0)) possible from {from} where {key} is not null group by {key} having count(*)>1 order by bytes desc limit 21 offset {offset}"),[])?;
    for g in &mut data {
        let mut q = json!({"sort":"old"});
        q[key] = g["key"].clone();
        g["items"] = list(c, &json!({"filters":q,"limit":12}))?["items"].take();
    }
    Ok(json!(data))
}
