use crate::security::*;
use anyhow::Result;
use rusqlite::{params, Connection};
use std::path::Path;
pub fn detect(p: &Path) -> Option<&'static str> {
    [
        ("package.json", "Node · JS/TS"),
        ("Cargo.toml", "Cargo · Rust"),
        ("requirements.txt", "Python"),
        ("pyproject.toml", "Python"),
        ("go.mod", "Go"),
        ("pom.xml", "Maven · Java"),
        ("build.gradle", "Gradle · Java/Kotlin"),
        ("CMakeLists.txt", "CMake · C/C++"),
        (".git", "Git"),
    ]
    .into_iter()
    .find(|(n, _)| p.join(n).symlink_metadata().is_ok_and(|m| !m.is_symlink()))
    .map(|v| v.1)
}

fn read_small(p: &Path, limit: u64) -> Option<String> {
    use std::io::Read;
    let f = open_safe(p, false).ok()?;
    if f.metadata().ok()?.len() > limit {
        return None;
    }
    let mut text = String::new();
    f.take(limit).read_to_string(&mut text).ok()?;
    Some(text)
}

// Never invoke a repository's hooks, smudge filters, fsmonitor or configuration.
fn commit_time(git: &Path) -> Option<i64> {
    use std::io::Read;
    let head = read_small(&git.join("HEAD"), 4096)?;
    let hash = if let Some(reference) = head.trim().strip_prefix("ref: ") {
        if !reference.starts_with("refs/") || reference.contains("..") {
            return None;
        }
        read_small(&git.join(reference), 256).or_else(|| {
            let refs = read_small(&git.join("packed-refs"), 1024 * 1024)?;
            refs.lines().find_map(|line| {
                let (id, name) = line.split_once(' ')?;
                (name == reference).then(|| id.to_owned())
            })
        })?
    } else {
        head
    };
    let hash = hash.trim();
    if !matches!(hash.len(), 40 | 64) || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let f = open_safe(
        &git.join("objects").join(&hash[..2]).join(&hash[2..]),
        false,
    )
    .ok()?;
    let mut data = Vec::new();
    flate2::read::ZlibDecoder::new(f.take(131072))
        .take(65536)
        .read_to_end(&mut data)
        .ok()?;
    if !data.starts_with(b"commit ") {
        return None;
    }
    let text = String::from_utf8_lossy(&data);
    text.lines()
        .take_while(|l| !l.is_empty())
        .find(|l| l.starts_with("committer "))?
        .split_whitespace()
        .rev()
        .nth(1)?
        .parse()
        .ok()
}

fn word(data: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_be_bytes(
        data.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

// Inspect only tracked paths already in the index. This is a one-way warning,
// never a claim that the working tree is clean.
fn changed(c: &Connection, p: &Path) -> Option<bool> {
    use rusqlite::OptionalExtension;
    use std::io::Read;
    let f = open_safe(&p.join(".git/index"), false).ok()?;
    if f.metadata().ok()?.len() > 8 * 1024 * 1024 {
        return None;
    }
    let mut data = Vec::new();
    f.take(8 * 1024 * 1024).read_to_end(&mut data).ok()?;
    if !data.starts_with(b"DIRC") || !matches!(word(&data, 4)?, 2 | 3) {
        return None;
    }
    let mut offset = 12;
    let mut query = c
        .prepare_cached("select size,modified from files where path=?")
        .ok()?;
    for _ in 0..word(&data, 8)? {
        let entry = data.get(offset..)?;
        let flags = u16::from_be_bytes(entry.get(60..62)?.try_into().ok()?);
        if flags & 0x3000 != 0 {
            return Some(true);
        }
        let start = if flags & 0x4000 != 0 { 64 } else { 62 };
        let len = entry.get(start..)?.iter().position(|b| *b == 0)?;
        if len > 4096 {
            return None;
        }
        let rel = path(&entry[start..start + len]);
        if rel
            .components()
            .any(|v| !matches!(v, std::path::Component::Normal(_)))
        {
            return None;
        }
        let row: Option<(i64, i64)> = query
            .query_row([raw(&p.join(rel))], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .ok()?;
        if let Some((size, mtime)) = row {
            if size as u32 != word(entry, 36)? || mtime as u32 != word(entry, 8)? {
                return Some(true);
            }
        }
        offset += (start + len + 1).next_multiple_of(8);
    }
    Some(false)
}
pub fn analyze(c: &Connection, p: &Path, kind: &str) -> Result<()> {
    let git = p.join(".git");
    let commit = commit_time(&git);
    let dirty = if changed(c, p) == Some(true) {
        "changed"
    } else if git.symlink_metadata().is_ok() {
        "unknown"
    } else {
        "none"
    };
    c.execute("with recursive tree(id) as (select id from directories where path=? union all select d.id from directories d join tree on d.parent=tree.id) insert into projects select ?,?,?,sum(size),sum(iif(build=1,size,0)),sum(iif(build=2,size,0)),coalesce(max(iif(build=0 and kind='code',modified,null)),max(iif(build=0,modified,null))),?,? from files where dir in tree having count(*)>0",params![raw(p),p.to_string_lossy(),p.file_name().unwrap().to_string_lossy(),kind,commit,dirty])?;
    Ok(())
}
