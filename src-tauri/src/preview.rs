use crate::{file_operations::checked, settings::*, thumbnail_generator::*};
use anyhow::Result;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{io::Read, num::NonZeroUsize, sync::Mutex};
pub struct Cache(Mutex<lru::LruCache<String, (Value, usize)>>);
impl Default for Cache {
    fn default() -> Self {
        Self(Mutex::new(lru::LruCache::new(
            NonZeroUsize::new(512).unwrap(),
        )))
    }
}
impl Cache {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear()
    }
    pub fn size(&self) -> usize {
        self.0.lock().unwrap().iter().map(|(_, (_, n))| n).sum()
    }
    pub fn get(&self, c: &Connection, s: &Settings, x: &Paths, id: i64, at: u64) -> Result<Value> {
        let (p, f, stamp) = checked(c, s, x, id)?;
        let key = format!("{stamp}-{at}");
        if let Some((data, _)) = self.0.lock().unwrap().get(&key) {
            return Ok(data.clone());
        }
        let ext = p
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        let kind = crate::file_metadata::kind(&ext);
        let result = match (kind, ext.as_str()) {
            ("image", _) => json!({"src":thumb(&f,0)?}),
            ("video", _) => {
                let meta = probe(&f).unwrap_or_default();
                json!({"src":thumb(&f,at)?,"meta":meta})
            }
            ("audio", _) => {
                let meta = probe(&f).unwrap_or_default();
                let cover = thumb(&f, 0).ok();
                let audio = media(
                    &f,
                    &[
                        "-ss",
                        &at.to_string(),
                        "-t",
                        "60",
                        "-vn",
                        "-ac",
                        "2",
                        "-ar",
                        "24000",
                        "-f",
                        "wav",
                        "pipe:1",
                    ],
                    6_000_000,
                )?;
                json!({"src":cover,"audio":uri("audio/wav",&audio),"meta":meta})
            }
            (_, "pdf") => {
                let page = (at + 1).to_string();
                let img = run(
                    &f,
                    "pdftoppm",
                    &[
                        "-singlefile",
                        "-f",
                        &page,
                        "-l",
                        &page,
                        "-scale-to",
                        "1200",
                        "-png",
                        "-",
                    ],
                    5_000_000,
                )?;
                json!({"src":uri("image/png",&img)})
            }
            ("archive", _) => {
                let bytes = run(&f, "bsdtar", &["-tf", "-"], 65536)
                    .or_else(|_| run(&f, "7z", &["l", "-si", "-tgzip"], 65536))?;
                json!({"text":String::from_utf8_lossy(&bytes)})
            }
            ("code", _) | (_, "txt" | "md" | "csv") => {
                let mut data = vec![];
                f.take(65536).read_to_end(&mut data)?;
                json!({"text":String::from_utf8_lossy(&data)})
            }
            _ => json!({}),
        };
        let bytes = result.to_string().len();
        let max = s.cache_mb * 1024 * 1024;
        if bytes <= max {
            let mut cache = self.0.lock().unwrap();
            let mut total: usize = cache.iter().map(|(_, (_, n))| n).sum();
            while total + bytes > max {
                if let Some((_, (_, n))) = cache.pop_lru() {
                    total -= n
                } else {
                    break;
                }
            }
            cache.put(key, (result.clone(), bytes));
        }
        Ok(result)
    }
}
