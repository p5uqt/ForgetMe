use anyhow::Result;
use rusqlite::{types::ValueRef, Connection, Params};
use serde_json::{json, Value};
use std::{path::Path, time::Duration};

pub fn open(path: &Path) -> Result<Connection> {
    let c = Connection::open(path)?;
    c.create_scalar_function(
        "fold",
        1,
        rusqlite::functions::FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| Ok(ctx.get::<String>(0)?.to_lowercase()),
    )?;
    c.busy_timeout(Duration::from_secs(5))?;
    c.execute_batch("PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-16384; PRAGMA temp_store=FILE;")?;
    Ok(c)
}
pub fn init(path: &Path) -> Result<()> {
    let mut c = open(path)?;
    c.execute_batch("PRAGMA journal_mode=WAL;")?;
    let version: i64 = c.query_row("pragma user_version", [], |r| r.get(0))?;
    anyhow::ensure!(version <= 2, "Newer database");
    if version == 0 {
        let tx = c.transaction()?;
        tx.execute_batch(include_str!("../migrations/001.sql"))?;
        tx.commit()?;
    }
    if version < 2 {
        let tx = c.transaction()?;
        tx.execute_batch(include_str!("../migrations/002.sql"))?;
        tx.commit()?;
    }
    Ok(())
}
pub fn rows(c: &Connection, sql: &str, args: impl Params) -> Result<Vec<Value>> {
    let mut stmt = c.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let data = stmt
        .query_map(args, |r| {
            let mut obj = json!({});
            for (i, n) in names.iter().enumerate() {
                obj[n] = match r.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(x) => json!(x),
                    ValueRef::Real(x) => json!(x),
                    ValueRef::Text(x) => json!(String::from_utf8_lossy(x)),
                    ValueRef::Blob(_) => Value::Null,
                };
            }
            Ok(obj)
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(data)
}
pub fn one(c: &Connection, sql: &str, args: impl Params) -> Result<Value> {
    Ok(rows(c, sql, args)?
        .into_iter()
        .next()
        .unwrap_or(Value::Null))
}
pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
