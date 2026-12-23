use crate::{
    database::*,
    file_operations, history,
    preview::Cache,
    recommendations,
    scanner::{self, Control, Progress},
    settings::*,
    statistics, trash_manager,
};
use anyhow::{ensure, Result};
use rusqlite::params;
use serde_json::{json, Value};
use std::{
    fs,
    sync::{atomic::Ordering, Arc, Mutex},
};
pub struct App {
    pub paths: Paths,
    pub ctl: Control,
    cache: Cache,
    write: Mutex<()>,
    slots: tokio::sync::Semaphore,
}
impl App {
    pub fn new(paths: Paths) -> Result<Self> {
        init(&paths.db)?;
        Ok(Self {
            paths,
            ctl: Control::default(),
            cache: Cache::default(),
            write: Mutex::new(()),
            slots: tokio::sync::Semaphore::new(2),
        })
    }
    pub fn dispatch(self: &Arc<Self>, op: &str, v: Value) -> Result<Value> {
        let x = &self.paths;
        let ctl = &self.ctl;
        if op == "progress" {
            let mut progress = ctl.progress.lock().unwrap().clone();
            if !progress.stage.is_empty() {
                if let Some(start) = *ctl.started.lock().unwrap() {
                    progress.elapsed = start.elapsed().as_secs_f64()
                }
            }
            return Ok(json!(progress));
        }
        if op == "control" {
            let mut p = ctl.progress.lock().unwrap();
            ensure!(!p.stage.is_empty(), "Idle");
            let flag = match v["mode"].as_str() {
                Some("pause") => 1,
                Some("cancel") => 2,
                _ => 0,
            };
            p.paused = flag == 1;
            ctl.flag.store(flag, Ordering::Relaxed);
            return Ok(json!(true));
        }
        let reading = matches!(
            op,
            "boot"
                | "stats"
                | "list"
                | "groups"
                | "map"
                | "history"
                | "projects"
                | "empty"
                | "preview"
                | "open"
                | "item"
        );
        let _lock = if reading {
            None
        } else {
            Some(self.write.lock().unwrap())
        };
        if !reading {
            ensure!(
                ctl.progress.lock().unwrap().stage.is_empty(),
                "Scan in progress"
            );
        }
        let mut c = open(&x.db)?;
        let s = Settings::load(&c)?;
        let id = v["id"].as_i64().unwrap_or(-1);
        let offset = v["offset"].as_u64().unwrap_or(0);
        let autostart = x
            .config
            .parent()
            .unwrap()
            .join("autostart/forgetme.desktop");
        match op {
            "boot" => {
                let initialized =
                    c.query_row("select exists(select 1 from settings)", [], |r| {
                        r.get::<_, bool>(0)
                    })?;
                let progress = ctl.progress.lock().unwrap().clone();
                let storage = json!({
                    "db":x.db, "config":x.config,
                    "bytes":x.db.metadata()?.len(),"cache":self.cache.size()
                });
                return Ok(json!({
                    "settings":s,"initialized":initialized,
                    "suggestions":suggestions(),"autostart":autostart.exists(),
                    "storage":storage,"progress":progress,"session":history::session(&c)?
                }));
            }
            "save" => {
                let next: Settings = serde_json::from_value(v["settings"].clone())?;
                next.save(&mut c, x)?;
                if next.cache_mb != s.cache_mb {
                    self.cache.clear()
                }
            }
            "scan" => {
                ensure!(!s.roots.is_empty(), "Choose folders");
                ctl.flag.store(0, Ordering::Relaxed);
                *ctl.progress.lock().unwrap() = Progress {
                    stage: "walk".into(),
                    ..Progress::default()
                };
                let state = self.clone();
                std::thread::spawn(move || {
                    let start = std::time::Instant::now();
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        scanner::run(&state.paths, &s, &state.ctl)
                    }))
                    .unwrap_or_else(|_| Err(anyhow::anyhow!("Scanner stopped")));
                    let mut p = state.ctl.progress.lock().unwrap();
                    p.stage.clear();
                    p.elapsed = start.elapsed().as_secs_f64();
                    p.paused = false;
                    p.error = if result.is_err() && state.ctl.flag.load(Ordering::Relaxed) == 2 {
                        "cancelled".into()
                    } else {
                        result.err().map(|e| e.to_string()).unwrap_or_default()
                    };
                });
            }
            "list" => return recommendations::list(&c, &v),
            "item" => {
                return one(
                    &c,
                    &format!(
                        "select {}{} where f.id=?",
                        recommendations::COLS,
                        recommendations::JOIN
                    ),
                    [id],
                )
            }
            "groups" => return recommendations::groups(&c, &v),
            "stats" => return statistics::stats(&c, &s, &v),
            "history" => return history::log(&c, &v),
            "map" => return statistics::map(&c, &v),
            "empty" => {
                let sql=format!("select id,display from directories where empty=1 order by display limit 81 offset {offset}");
                return Ok(json!(rows(&c, &sql, [])?));
            }
            "projects" => {
                let sql=format!("select * from projects order by max(coalesce(modified,0),coalesce(git,0)) limit 81 offset {offset}");
                return Ok(json!(rows(&c, &sql, [])?));
            }
            "preview" => {
                return self
                    .cache
                    .get(&c, &s, x, id, v["at"].as_u64().unwrap_or(0).min(864000))
            }
            "open" => file_operations::open_location(
                &c,
                &s,
                x,
                id,
                v["mode"].as_str().unwrap_or("location"),
            )?,
            "start" | "decide" | "undo" | "choose" => {
                let tx = c.transaction()?;
                match op {
                    "start" => history::start(&tx, &v)?,
                    "undo" => history::undo(&tx, &s)?,
                    "choose" => {
                        let ids=rows(&tx,"select file from duplicates where hash=(select hash from duplicates where file=?1) and file<>?1",[id])?;
                        ensure!(!ids.is_empty(), "No group");
                        let keeper = one(&tx, "select action from decisions where file=?", [id])?;
                        ensure!(keeper["action"] != "pending", "Unmark the keeper first");
                        file_operations::checked(&tx, &s, x, id)?;
                        for item in ids {
                            let file = item["file"].as_i64().unwrap();
                            if one(&tx, "select action from decisions where file=?", [file])?
                                .is_null()
                            {
                                file_operations::checked(&tx, &s, x, file)?;
                                history::decide(&tx, &s, file, "pending", 0)?;
                            }
                        }
                    }
                    _ => {
                        let action = v["action"].as_str().unwrap_or("");
                        if action == "pending" {
                            file_operations::checked(&tx, &s, x, id)?;
                        }
                        history::decide(&tx, &s, id, action, v["until"].as_i64().unwrap_or(0))?;
                    }
                }
                tx.commit()?;
            }
            "tick" => {
                let elapsed = v["seconds"].as_i64().unwrap_or(0).clamp(0, 3600);
                c.execute(
                    "update sessions set seconds=seconds+? where id=? and ended is null",
                    params![elapsed, id],
                )?;
            }
            "finish" => {
                let tx = c.transaction()?;
                tx.execute_batch(
                    "update sessions set ended=unixepoch() where ended is null;delete from queue;",
                )?;
                if !s.history {
                    tx.execute("delete from history where token is null", [])?;
                }
                tx.commit()?;
            }
            "trash" => {
                ensure!(v["confirmed"] == true, "Confirmation required");
                trash_manager::send(&mut c, &s, x, id)?;
                self.cache.clear()
            }
            "restore" => trash_manager::restore(&mut c, &s, x, id)?,
            "clearCache" => self.cache.clear(),
            "clearHistory" => {
                c.execute_batch(
                    "begin;delete from history;delete from arrivals;delete from statistics;
                    delete from scans;update files set scan=0;
                    delete from sessions;update decisions set session=null;delete from queue;commit;",
                )?;
            }
            "resetLearning" => {
                c.execute("delete from preferences", [])?;
            }
            "resetIndex" => {
                c.execute_batch(
                    "begin;delete from directories;delete from files;delete from scans;
                    delete from projects;delete from duplicates;delete from checksums;
                    delete from similar;delete from queue;delete from decisions;
                    update sessions set ended=unixepoch() where ended is null;commit;",
                )?;
                self.cache.clear()
            }
            "export" => {
                let dest = x.config.join(format!("settings-{}.json", now()));
                let mut f = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(dest)?;
                serde_json::to_writer_pretty(&mut f, &s)?;
            }
            "autostart" => {
                let prefix =
                    "[Desktop Entry]\nType=Application\nName=ForgetMe\nX-ForgetMe-Managed=true\n";
                if v["enabled"] == true {
                    use std::io::Write;
                    fs::create_dir_all(autostart.parent().unwrap())?;
                    let mut file = fs::OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(&autostart)?;
                    writeln!(
                        file,
                        "{prefix}Exec=\"{}\"",
                        std::env::current_exe()?
                            .to_string_lossy()
                            .replace('%', "%%")
                            .replace('"', "\\\"")
                    )?;
                } else {
                    ensure!(
                        fs::read_to_string(&autostart)?.starts_with(prefix),
                        "Unmanaged entry"
                    );
                    fs::remove_file(autostart)?;
                }
            }
            _ => anyhow::bail!("Unknown command"),
        }
        Ok(json!(true))
    }
}
#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn request(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Arc<App>>,
    op: String,
    payload: Value,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Unknown window".into());
    }
    if op == "pick" {
        use gtk::prelude::*;
        let (tx, rx) = tokio::sync::oneshot::channel();
        let parent = window.clone();
        window
            .run_on_main_thread(move || {
                let dialog = gtk::FileChooserDialog::with_buttons(
                    Some("ForgetMe"),
                    parent.gtk_window().ok().as_ref(),
                    gtk::FileChooserAction::SelectFolder,
                    &[
                        (
                            match payload["lang"].as_str() {
                                Some("uk") => "Скасувати",
                                Some("en") => "Cancel",
                                _ => "Отмена",
                            },
                            gtk::ResponseType::Cancel,
                        ),
                        ("OK", gtk::ResponseType::Accept),
                    ],
                );
                let response = dialog.run();
                let selected = if response == gtk::ResponseType::Accept {
                    dialog.filename()
                } else {
                    None
                };
                dialog.close();
                let _ = tx.send(selected.and_then(|p| p.into_os_string().into_string().ok()));
            })
            .map_err(|e| e.to_string())?;
        return rx.await.map(|p| json!(p)).map_err(|e| e.to_string());
    }
    let app = state.inner().clone();
    let _permit = if op == "preview" {
        Some(state.slots.acquire().await.map_err(|e| e.to_string())?)
    } else {
        None
    };
    tokio::task::spawn_blocking(move || app.dispatch(&op, payload))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}
