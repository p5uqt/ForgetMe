use anyhow::{ensure, Result};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, os::unix::fs::DirBuilderExt, path::PathBuf};

#[derive(Debug, Clone)]
pub struct Paths {
    pub db: PathBuf,
    pub config: PathBuf,
    pub cache: PathBuf,
    pub trash: PathBuf,
    pub home: PathBuf,
}
impl Paths {
    pub fn system() -> Result<Self> {
        let data = dirs::data_dir().ok_or_else(|| anyhow::anyhow!("XDG"))?;
        let p = Self {
            db: data.join("forgetme/index.sqlite"),
            config: dirs::config_dir().unwrap().join("forgetme"),
            cache: dirs::cache_dir().unwrap().join("forgetme"),
            trash: data.join("Trash"),
            home: dirs::home_dir().unwrap(),
        };
        for d in [p.db.parent().unwrap(), &p.config, &p.cache] {
            fs::DirBuilder::new()
                .mode(0o700)
                .recursive(true)
                .create(d)?;
        }
        Ok(p)
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(default)]
pub struct Settings {
    pub roots: Vec<String>,
    pub excluded: Vec<String>,
    pub extensions: String,
    pub depth: usize,
    pub min_size: u64,
    pub min_age: i64,
    pub hidden: bool,
    pub external: bool,
    pub workers: usize,
    pub eco: bool,
    pub delay: u64,
    pub similar: bool,
    pub adaptive: bool,
    pub keep_days: i64,
    pub weights: [i64; 7],
    pub access_weight: i64,
    pub history: bool,
    pub cache_mb: usize,
    pub ui: Value,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            roots: vec![],
            excluded: vec![],
            extensions: String::new(),
            depth: 64,
            min_size: 0,
            min_age: 0,
            hidden: false,
            external: false,
            workers: 2,
            eco: false,
            delay: 0,
            similar: false,
            adaptive: true,
            keep_days: 180,
            access_weight: 8,
            weights: [55, 12, 18, 20, 8, 10, 5],
            history: true,
            cache_mb: 64,
            ui: json!({}),
        }
    }
}
impl Settings {
    pub fn load(c: &Connection) -> Result<Self> {
        let body: Option<String> = c
            .query_row("select body from settings", [], |r| r.get(0))
            .optional()?;
        Ok(if let Some(b) = body {
            serde_json::from_str(&b)?
        } else {
            Self::default()
        })
    }
    pub fn save(&self, c: &mut Connection, paths: &Paths) -> Result<()> {
        ensure!(
            (0..=100).contains(&self.access_weight)
                && self.depth <= 512
                && self.workers > 0
                && self.workers <= 16
                && self.min_age >= 0
                && self.min_age <= 36500
                && (1..=36500).contains(&self.keep_days)
                && self.cache_mb <= 512
                && self.delay <= 1000
                && self.weights.iter().all(|v| (0..=100).contains(v)),
            "Invalid settings"
        );
        let ui = self
            .ui
            .as_object()
            .ok_or_else(|| anyhow::anyhow!("Invalid interface settings"))?;
        for (key, value) in ui {
            ensure!(
                value.is_number() || value.is_boolean() || value.is_string(),
                "Invalid value for {key}"
            );
            if key.starts_with("filter:") {
                let filter: Value = serde_json::from_str(value.as_str().unwrap_or(""))?;
                ensure!(filter.is_object(), "Invalid collection");
            }
            if matches!(key.as_str(), "left" | "right" | "up" | "down") {
                ensure!(
                    matches!(
                        value.as_str(),
                        Some("keep" | "favorite" | "later" | "pending")
                    ),
                    "Invalid gesture"
                );
            }
        }
        for (key, low, high) in [
            ("scale", 85, 125),
            ("swipe", 35, 300),
            ("duration", 0, 1440),
            ("media", 18, 55),
        ] {
            if let Some(v) = ui.get(key) {
                ensure!(
                    v.as_i64().is_some_and(|n| (low..=high).contains(&n)),
                    "Invalid {key}"
                );
            }
        }
        for root in &self.roots {
            crate::security::validate_root(root.as_ref(), self, paths)?;
        }
        let tx = c.transaction()?;
        tx.execute(
            "insert or replace into settings values(1,?)",
            [serde_json::to_string(self)?],
        )?;
        tx.execute("delete from exclusions", [])?;
        for d in &self.excluded {
            tx.execute("insert or ignore into exclusions values(?)", [d])?;
        }
        tx.commit()?;
        Ok(())
    }
}
pub fn suggestions() -> Value {
    let home = dirs::home_dir();
    let mut roots = vec![];
    for p in [
        dirs::download_dir(),
        dirs::document_dir(),
        dirs::picture_dir(),
        dirs::video_dir(),
        dirs::audio_dir(),
        dirs::desktop_dir(),
    ]
    .into_iter()
    .flatten()
    {
        if p.is_dir() && Some(&p) != home.as_ref() && !roots.contains(&p) {
            roots.push(p);
        }
    }
    let mounts: Vec<String> = fs::read_to_string("/proc/self/mountinfo")
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.split_whitespace().nth(4))
        .filter(|s| {
            s.starts_with("/mnt/") || s.starts_with("/media/") || s.starts_with("/run/media/")
        })
        .map(|s| s.replace("\\040", " "))
        .collect();
    json!({"roots":roots,"mounts":mounts})
}
