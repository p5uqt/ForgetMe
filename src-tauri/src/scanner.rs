use crate::{
    database::*, duplicate_finder, file_metadata, forget_score, project_detector, security::*,
    settings::*, similarity, statistics,
};
use anyhow::{ensure, Result};
use rusqlite::params;
use serde::Serialize;
use std::{
    os::unix::fs::MetadataExt,
    path::Path,
    sync::{
        atomic::{AtomicU8, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use walkdir::WalkDir;
#[derive(Default, Serialize, Clone, Debug)]
pub struct Progress {
    pub stage: String,
    pub path: String,
    pub files: u64,
    pub bytes: u64,
    pub errors: u64,
    pub elapsed: f64,
    pub paused: bool,
    pub done: usize,
    pub total: usize,
    pub error: String,
}
#[derive(Default)]
pub struct Control {
    pub progress: Mutex<Progress>,
    pub flag: std::sync::Arc<AtomicU8>,
    pub started: Mutex<Option<Instant>>,
}
impl Control {
    pub fn check(&self) -> Result<()> {
        loop {
            match self.flag.load(Ordering::Relaxed) {
                1 => std::thread::sleep(Duration::from_millis(80)),
                2 => anyhow::bail!("cancelled"),
                _ => return Ok(()),
            }
        }
    }
    pub fn stage(&self, name: &str, total: usize) {
        let mut p = self.progress.lock().unwrap();
        p.stage = name.into();
        p.total = total;
        p.done = 0;
    }
    pub fn tick(&self, n: usize) {
        self.progress.lock().unwrap().done += n
    }
}
pub fn run(x: &Paths, s: &Settings, ctl: &Control) -> Result<()> {
    let start = Instant::now();
    ensure!(!s.roots.is_empty(), "Select a folder");
    let mut db = open(&x.db)?;
    *ctl.started.lock().unwrap() = Some(start);
    let flag = ctl.flag.clone();
    db.progress_handler(
        8192,
        Some(move || {
            while flag.load(Ordering::Relaxed) == 1 {
                std::thread::sleep(Duration::from_millis(60))
            }
            flag.load(Ordering::Relaxed) == 2
        }),
    );
    let c = db.transaction()?;
    let roots = &s.roots;
    let scope = serde_json::to_string(roots)?;
    c.execute(
        "insert into scans(at,scope) values(?,?)",
        params![now(), scope],
    )?;
    let scan = c.last_insert_rowid();
    c.execute("delete from directories", [])?;
    c.execute("delete from projects", [])?;
    let downloads = dirs::download_dir().filter(|v| v != &x.home);
    c.execute_batch("create temp table arrivals_scan(kind text primary key,n integer);create temp trigger count_arrivals after insert on files begin insert into arrivals_scan values(new.kind,1) on conflict(kind) do update set n=n+1;end;")?;
    let mut projects = vec![];
    ctl.stage("walk", 0);
    let mut seen = Vec::new();
    let mut sorted = roots.clone();
    sorted.sort();
    sorted.dedup();
    for root in &sorted {
        let base = Path::new(root);
        if seen.iter().any(|d: &&Path| base.starts_with(d)) {
            continue;
        }
        validate_root(base, s, x)?;
        seen.push(base);
        let dev = base.metadata()?.dev();
        let mut stack = Vec::<(i64, bool)>::new();
        let mut walk = WalkDir::new(base)
            .follow_links(false)
            .follow_root_links(false)
            .same_file_system(!s.external)
            .max_depth(s.depth + 1)
            .into_iter();
        while let Some(entry) = walk.next() {
            ctl.check()?;
            let Ok(e) = entry else {
                ctl.progress.lock().unwrap().errors += 1;
                continue;
            };
            let p = e.path();
            if e.file_type().is_symlink() {
                continue;
            }
            if !allowed(p, s, x) {
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            }
            if e.file_type().is_dir() {
                if e.depth() > s.depth {
                    walk.skip_current_dir();
                    continue;
                }
                stack.truncate(e.depth());
                let empty = std::fs::read_dir(p).is_ok_and(|mut r| r.next().is_none());
                c.prepare_cached(
                    "insert into directories(path,display,parent,root,empty) values(?,?,?,?,?)",
                )?
                .execute(params![
                    raw(p),
                    p.to_string_lossy(),
                    stack.last().map(|v| v.0),
                    root,
                    empty
                ])?;
                let strict = rustix::fs::statvfs(p).is_ok_and(|s| {
                    use rustix::fs::StatVfsMountFlags as Flags;
                    !s.f_flag.intersects(Flags::NOATIME | Flags::RELATIME)
                });
                stack.push((c.last_insert_rowid(), strict));
                if file_metadata::part(p) == 0 {
                    if let Some(k) = project_detector::detect(p) {
                        projects.push((p.to_owned(), k));
                    }
                }
                let mut status = ctl.progress.lock().unwrap();
                status.path = p.to_string_lossy().into_owned();
                status.elapsed = start.elapsed().as_secs_f64();
                continue;
            }
            if !e.file_type().is_file() {
                continue;
            }
            match file_metadata::insert(
                &c,
                p,
                root,
                *stack.last().unwrap(),
                scan,
                s,
                downloads.as_deref(),
            ) {
                Ok(Some(size)) => {
                    let mut status = ctl.progress.lock().unwrap();
                    status.files += 1;
                    status.bytes += size;
                    status.elapsed = start.elapsed().as_secs_f64();
                    if status.files.is_multiple_of(64) && (s.eco || s.delay > 0) {
                        drop(status);
                        std::thread::sleep(Duration::from_millis(s.delay.max(if s.eco {
                            20
                        } else {
                            0
                        })))
                    }
                }
                Ok(None) => (),
                Err(e) if e.is::<std::io::Error>() => ctl.progress.lock().unwrap().errors += 1,
                Err(e) => return Err(e),
            }
        }
        ensure!(base.metadata()?.dev() == dev, "Volume changed");
    }
    c.execute("delete from files where scan<>?", [scan])?;
    c.execute_batch(
        "delete from decisions where file not in(select id from files);
 delete from queue where file not in(select id from files);
 delete from checksums where file not in(select id from files);
 update directories set size=coalesce((select sum(size) from files where dir=directories.id),0);
 delete from duplicates;delete from similar;",
    )?;
    let mut dirs = c.prepare("select id,parent,size from directories order by id desc")?;
    let mut add = c.prepare("update directories set size=size+? where id=?")?;
    let mut cursor = dirs.query([])?;
    while let Some(r) = cursor.next()? {
        ctl.check()?;
        add.execute(params![r.get::<_, i64>(2)?, r.get::<_, Option<i64>>(1)?])?;
    }
    drop(cursor);
    drop(add);
    drop(dirs);
    duplicate_finder::find(&c, s, ctl)?;
    // A previously confirmed peer vanished or changed. Require a new decision.
    c.execute_batch("delete from decisions where file in(
        select p.file from protected_copies p left join duplicates d using(file) where d.hash is null or p.hash!=d.hash
    );")?;
    if s.similar {
        similarity::find(&c, ctl)?;
    }
    ctl.stage("score", 0);
    forget_score::refresh(&c, s, ctl)?;
    ctl.stage("projects", projects.len());
    for (p, k) in projects {
        ctl.check()?;
        project_detector::analyze(&c, &p, k)?;
        ctl.tick(1)
    }
    if s.history
        && c.query_row(
            "select exists(select 1 from statistics where scope=?)",
            [&scope],
            |r| r.get::<_, bool>(0),
        )?
    {
        c.execute("insert into arrivals select strftime('%Y-%m','now','localtime'),kind,n,? from arrivals_scan where true on conflict(month,kind,scope) do update set n=arrivals.n+excluded.n",[&scope])?;
    }
    statistics::record(&c, s, &scope)?;
    ctl.check()?;
    let mut status = ctl.progress.lock().unwrap();
    status.elapsed = start.elapsed().as_secs_f64();
    c.execute(
        "update scans set files=?,bytes=?,errors=?,elapsed=? where id=?",
        params![
            status.files,
            status.bytes,
            status.errors,
            status.elapsed,
            scan
        ],
    )?;
    c.commit()?;
    Ok(())
}
