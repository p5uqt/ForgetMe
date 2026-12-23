use crate::{database::*, recommendations::*, settings::Settings};
use anyhow::{ensure, Result};
use rusqlite::{params, params_from_iter, Connection};
use serde_json::{json, Value};
pub fn session(c: &Connection) -> Result<Value> {
    one(c,"select coalesce((select id from sessions where ended is null),0) id,coalesce((select mode from sessions where ended is null),'') mode,coalesce((select seconds from sessions where ended is null),0) seconds,coalesce((select limit_s from sessions where ended is null),0) limit_s,coalesce((select target from sessions where ended is null),0) target,(select count(*) from queue) as 'left',(select count(*) from history where session in(select id from sessions where ended is null) and undone=0 and action in ('pending','later','keep','favorite','capsule')) seen,count(*) pending,coalesce(sum(size),0) bytes from decisions join files on file=id where action='pending'",[])
}
pub fn start(c: &Connection, v: &Value) -> Result<()> {
    let mode = v["mode"].as_str().unwrap_or("normal");
    let target = v["target"].as_i64().unwrap_or(0).max(0);
    let limit = v["seconds"].as_i64().unwrap_or(0).clamp(0, 86400);
    if mode != "add" {
        c.execute(
            "update sessions set ended=unixepoch() where ended is null",
            [],
        )?;
        c.execute("delete from queue", [])?;
    }
    if c.query_row(
        "select count(*) from sessions where ended is null",
        [],
        |r| r.get::<_, i64>(0),
    )? == 0
    {
        c.execute(
            "insert into sessions(started,mode,target,limit_s) values(unixepoch(),?,?,?)",
            params![mode, target, limit],
        )?;
    }
    let (mut expr, mut args) = filter(&v["filters"]);
    if let Some(id) = v["id"].as_i64() {
        expr += " and f.id=?";
        args.push(id.into());
    }
    let order = match v["sort"].as_str() {
        Some("size") => "size desc",
        Some("old") => "modified",
        _ => "score desc,size desc",
    };
    let sql = if target > 0 {
        format!("with ranked as(select f.id,size,row_number() over(order by (copies>0) desc,score/10 desc,size desc,modified,f.id) pos {JOIN} where {expr} and {ELIGIBLE} and links=1 and size>0 and (copies=0 or f.id<>(select min(file) from duplicates where hash=h.hash))) insert into queue select id,pos from (select *,sum(size) over(order by pos) running from ranked) where running-size<{target}")
    } else {
        format!("insert or ignore into queue select f.id,(select coalesce(max(position),0) from queue)+row_number() over(order by {order},f.id) {JOIN} where {expr} and {ELIGIBLE}")
    };
    c.execute(&sql, params_from_iter(args))?;
    Ok(())
}
pub fn decide(c: &Connection, s: &Settings, id: i64, action: &str, until: i64) -> Result<()> {
    ensure!(
        matches!(
            action,
            "pending" | "keep" | "favorite" | "later" | "capsule" | "clear"
        ),
        "Invalid action"
    );
    let prev = one(
        c,
        "select action,at,until,session from decisions where file=?",
        [id],
    )?;
    ensure!(
        prev["action"] != "favorite" || action == "clear",
        "Favorite is protected"
    );
    ensure!(
        prev["action"] != action || prev["until"].as_i64().is_some_and(|t| t > 0 && t <= now()),
        "Already marked"
    );
    let file = one(
        c,
        "select display,size,kind,links from files where id=?",
        [id],
    )?;
    ensure!(!file.is_null(), "File missing");
    if action == "pending" {
        ensure!(file["links"] == 1, "Hard link protected");
        ensure!(has_survivor(c, id)?, "Keep at least one copy");
    }
    let session = one(
        c,
        "select id from sessions where ended is null and exists(select 1 from queue where file=?)",
        [id],
    )?["id"]
        .as_i64();
    let expiry = match action {
        "keep" => now() + s.keep_days * 86400,
        "later" => now() + 86400,
        "capsule" => {
            ensure!(until > now(), "Choose a future date");
            until
        }
        _ => 0,
    };
    c.execute("insert into history(at,action,file,path,size,kind,previous,session) select unixepoch(),?,id,display,size,kind,?,? from files where id=?",params![action,prev.to_string(),session,id])?;
    c.execute("delete from queue where file=?", [id])?;
    if action == "clear" {
        c.execute("delete from decisions where file=?", [id])?;
    } else {
        c.execute(
            "insert or replace into decisions values(?,?,unixepoch(),?,?)",
            params![id, action, expiry, session],
        )?;
    }
    if s.adaptive {
        learn(c, file["kind"].as_str().unwrap_or("other"), action, 1)?;
    }
    Ok(())
}
pub fn has_survivor(c: &Connection, id: i64) -> Result<bool> {
    Ok(c.query_row("select not exists(select 1 from duplicates where file=?1) or exists(select 1 from duplicates h left join decisions d using(file) where h.hash=(select hash from duplicates where file=?1) and h.file<>?1 and coalesce(action,'')<>'pending')",[id],|r|r.get(0))?)
}
fn learn(c: &Connection, k: &str, action: &str, sign: i64) -> Result<()> {
    let n = match action {
        "keep" | "favorite" => -1,
        "pending" => 1,
        _ => 0,
    } * sign;
    c.execute("insert into preferences values(?,?) on conflict(kind) do update set weight=max(-15,min(15,weight+excluded.weight))",params![k,n])?;
    Ok(())
}
pub fn undo(c: &Connection, s: &Settings) -> Result<()> {
    let last=one(c,"select * from history where undone=0 and previous is not null and file in(select id from files) order by id desc limit 1",[])?;
    let id = last["file"]
        .as_i64()
        .ok_or_else(|| anyhow::anyhow!("Nothing to undo"))?;
    let prev: Value = serde_json::from_str(last["previous"].as_str().unwrap())?;
    c.execute("delete from decisions where file=?", [id])?;
    if let Some(a) = prev["action"].as_str() {
        ensure!(a != "pending" || has_survivor(c, id)?, "Keep one copy");
        c.execute(
            "insert into decisions values(?,?,?,?,?)",
            params![
                id,
                a,
                prev["at"].as_i64(),
                prev["until"].as_i64(),
                prev["session"].as_i64()
            ],
        )?;
    }
    if last["session"].as_i64().is_some() {
        c.execute("insert or ignore into queue select ?,coalesce(min(position),0)-1 from queue having exists(select id from sessions where ended is null and id=?)",params![id,last["session"].as_i64()])?;
    }
    if s.adaptive {
        learn(
            c,
            last["kind"].as_str().unwrap(),
            last["action"].as_str().unwrap(),
            -1,
        )?;
    }
    c.execute(
        "update history set undone=1 where id=?",
        [last["id"].as_i64()],
    )?;
    Ok(())
}
pub fn log(c: &Connection, v: &Value) -> Result<Value> {
    let offset = v["offset"].as_u64().unwrap_or_default();
    Ok(json!(rows(c,&format!("select id,at,action,path,size,undone,token is not null as restorable from history order by id desc limit 81 offset {offset}"),[])?))
}
