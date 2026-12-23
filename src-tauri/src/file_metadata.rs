use crate::{database::now, security::*, settings::Settings};
use anyhow::Result;
use regex::Regex;
use rusqlite::{params, Connection, OptionalExtension};
use std::{os::unix::fs::MetadataExt, path::Path, sync::LazyLock};
pub fn kind(ext: &str) -> &'static str {
    match ext {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif" | "heic" | "tiff" => "image",
        "mp4" | "mkv" | "webm" | "mov" | "avi" | "m4v" => "video",
        "mp3" | "flac" | "wav" | "ogg" | "m4a" | "opus" => "audio",
        "zip" | "tar" | "gz" | "7z" | "rar" | "xz" | "bz2" | "tgz" => "archive",
        "pdf" | "txt" | "md" | "csv" | "doc" | "docx" | "xls" | "xlsx" | "pptx" | "odt" | "rtf" => {
            "document"
        }
        "py" | "rs" | "js" | "jsx" | "ts" | "tsx" | "c" | "cpp" | "h" | "hpp" | "java" | "sh"
        | "bash" | "yaml" | "yml" | "json" | "toml" | "go" | "css" | "html" => "code",
        _ => "other",
    }
}
pub fn part(p: &Path) -> i64 {
    for v in p.iter() {
        match v.to_str().unwrap_or_default() {
            "node_modules" | ".venv" | "venv" => return 1,
            "target" | "__pycache__" | "dist" | "build" | ".next" | ".cache" => return 2,
            _ => (),
        }
    }
    0
}
pub fn insert(
    c: &Connection,
    p: &Path,
    root: &str,
    (dir, strict): (i64, bool),
    scan: i64,
    s: &Settings,
    downloads: Option<&Path>,
) -> Result<Option<u64>> {
    let m = p.symlink_metadata()?;
    if !m.is_file()
        || m.len() < s.min_size
        || m.mtime() > now() - s.min_age * 86400 && s.min_age > 0
    {
        return Ok(None);
    }
    let name = p.file_name().unwrap().to_string_lossy();
    let ext = p
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if s.extensions
        .split([',', ' ', ';'])
        .any(|v| !v.is_empty() && v.trim_start_matches('.').eq_ignore_ascii_case(&ext))
    {
        return Ok(None);
    }
    let k = kind(&ext);
    static SUFFIX: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)([ ._-]+(final\d*|real|copy\d*|v\d+|копия|копія)| ?\(\d+\))+$").unwrap()
    });
    let version = if k == "document" {
        Some(format!(
            "{}.{}",
            SUFFIX.replace(
                &p.file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase(),
                ""
            ),
            ext
        ))
    } else {
        None
    };
    let download = downloads.is_some_and(|d| p.starts_with(d))
        || p.iter()
            .any(|v| matches!(v.to_str(), Some("Downloads" | "Загрузки" | "Завантаження")));
    let temp = matches!(
        ext.as_str(),
        "tmp" | "temp" | "part" | "crdownload" | "swp" | "partial"
    ) || name.ends_with('~');
    let created = m
        .created()
        .ok()
        .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64);
    let accessed = (strict
        && m.uid() == rustix::process::getuid().as_raw()
        && m.atime() > 0
        && m.atime() <= now())
    .then_some(m.atime());
    let stamp = stamp(&m);
    let old: Option<(i64, String)> = c
        .prepare_cached("select id,stamp from files where path=?")?
        .query_row([raw(p)], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    if let Some((id, prev)) = old {
        if stamp == prev {
            c.prepare_cached("update files set scan=?,dir=?,root=?,accessed=? where id=?")?
                .execute(params![scan, dir, root, accessed, id])?;
            return Ok(Some(m.len()));
        }
        c.prepare_cached("delete from files where id=?")?
            .execute([id])?;
    }
    c.prepare_cached("insert into files(path,display,name,dir,root,disk,ext,kind,size,allocated,links,identity,stamp,modified,created,download,temp,build,version,scan,first_seen,accessed) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")?.execute(params![raw(p),p.to_string_lossy(),name,dir,root,m.dev().to_string(),ext,k,m.len() as i64,(m.blocks()*512) as i64,m.nlink() as i64,format!("{}:{}",m.dev(),m.ino()),stamp,m.mtime(),created,download,temp,part(p),version,scan,now(),accessed])?;
    Ok(Some(m.len()))
}
