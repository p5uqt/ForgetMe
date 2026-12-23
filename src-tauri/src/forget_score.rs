use crate::{database::now, scanner::Control, settings::Settings};
use anyhow::Result;
use rusqlite::{params, Connection};
pub fn calculate(days: i64, age: i64, flags: [bool; 5], pref: i64, w: [i64; 7]) -> (i64, [i64; 8]) {
    let [download, copy, temp, newer, complete] = flags;
    let f = [
        days.clamp(0, 730) * w[0] / 730,
        w[1] * download as i64,
        w[2] * copy as i64,
        w[3] * temp as i64,
        w[4] * age.clamp(0, 1095) / 1095,
        w[5] * newer as i64,
        w[6] * complete as i64,
        pref.clamp(-15, 15),
    ];
    (f.iter().sum::<i64>().clamp(0, 100), f)
}
pub fn refresh(c: &Connection, s: &Settings, ctl: &Control) -> Result<()> {
    c.execute_batch("update files set newer=version is not null and exists(select 1 from files f where f.version=files.version and f.modified>files.modified),copies=0;
 with counts as materialized(select hash,count(*)-1 n from duplicates group by hash)
 update files set copies=n from duplicates d join counts using(hash) where files.id=d.file;")?;
    let mut stmt=c.prepare("select id,modified,created,download,copies,temp,newer,coalesce(weight,0),accessed from files left join preferences using(kind)")?;
    let mut cursor = stmt.query([])?;
    let mut update = c.prepare("update files set score=?,factors=? where id=?")?;
    let t = now();
    while let Some(r) = cursor.next()? {
        ctl.check()?;
        let d = r.get::<_, bool>(3)?;
        let temp = r.get::<_, bool>(5)?;
        let (_, f) = calculate(
            (t - r.get::<_, i64>(1)?) / 86400,
            (t - r.get::<_, Option<i64>>(2)?.unwrap_or(t)) / 86400,
            [d, r.get::<_, i64>(4)? > 0, temp, r.get(6)?, d && !temp],
            if s.adaptive { r.get(7)? } else { 0 },
            s.weights,
        );
        let mut f = f.to_vec();
        // A recent filesystem read can only lower priority. It does not identify who opened a file.
        let recent = r
            .get::<_, Option<i64>>(8)?
            .is_some_and(|a| a > t - 30 * 86400);
        f.push(if recent { -s.access_weight } else { 0 });
        let score = f.iter().sum::<i64>().clamp(0, 100);
        update.execute(params![
            score,
            serde_json::to_string(&f)?,
            r.get::<_, i64>(0)?
        ])?;
    }
    Ok(())
}
