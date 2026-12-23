use crate::settings::*;
use anyhow::{ensure, Result};
use rustix::fs::{openat2, Mode, OFlags, ResolveFlags, CWD};
use std::{
    fs::{File, Metadata},
    os::unix::{ffi::OsStrExt, fs::MetadataExt},
    path::{Component, Path, PathBuf},
};

pub fn raw(p: &Path) -> &[u8] {
    p.as_os_str().as_bytes()
}
pub fn path(b: &[u8]) -> PathBuf {
    PathBuf::from(std::ffi::OsStr::from_bytes(b))
}
pub fn stamp(m: &Metadata) -> String {
    format!(
        "{}:{}:{}:{}:{}:{}:{}",
        m.dev(),
        m.ino(),
        m.len(),
        m.mtime(),
        m.mtime_nsec(),
        m.ctime(),
        m.ctime_nsec()
    )
}
pub fn open_safe(p: &Path, dir: bool) -> Result<File> {
    let flags = OFlags::CLOEXEC
        | OFlags::NOFOLLOW
        | if dir {
            OFlags::DIRECTORY | OFlags::PATH
        } else {
            OFlags::RDONLY | OFlags::NONBLOCK
        };
    let open = |flags| openat2(CWD, p, flags, Mode::empty(), ResolveFlags::NO_SYMLINKS);
    let fd = if dir {
        open(flags)?
    } else {
        open(flags | OFlags::NOATIME).or_else(|err| {
            if err == rustix::io::Errno::PERM {
                open(flags)
            } else {
                Err(err)
            }
        })?
    };
    let f = File::from(fd);
    ensure!(dir || f.metadata()?.is_file(), "Not a file");
    Ok(f)
}
pub fn allowed(p: &Path, s: &Settings, x: &Paths) -> bool {
    if !p.is_absolute()
        || p.components()
            .any(|c| matches!(c, Component::ParentDir | Component::CurDir))
    {
        return false;
    }
    if [
        "/proc", "/sys", "/dev", "/run", "/boot", "/etc", "/usr", "/var", "/root",
    ]
    .iter()
    .any(|d| p.starts_with(d))
        && !(s.external && p.starts_with("/run/media") && p.components().count() >= 5)
    {
        return false;
    }
    if [".ssh", ".gnupg", ".password-store"]
        .iter()
        .any(|d| p.starts_with(x.home.join(d)))
        || [x.db.parent().unwrap(), &x.cache, &x.config, &x.trash]
            .iter()
            .any(|d| p.starts_with(d))
        || s.excluded.iter().any(|d| p.starts_with(d))
    {
        return false;
    }
    !p.iter().any(|part| {
        let n = part.as_bytes();
        n == b"app.forgetme.desktop"
            || n == b".git"
            || n == b".Trash"
            || n.starts_with(b".Trash-")
            || (!s.hidden && n.starts_with(b"."))
    })
}
pub fn validate_root(p: &Path, s: &Settings, x: &Paths) -> Result<()> {
    ensure!(
        p.parent().is_some() && allowed(p, s, x),
        "Protected or hidden folder: {}",
        p.display()
    );
    ensure!(
        s.external
            || !["/mnt", "/media", "/run/media"]
                .iter()
                .any(|d| p.starts_with(d)),
        "Enable external disks"
    );
    open_safe(p, true)?;
    Ok(())
}
pub fn verify(p: &Path, expected: &str, s: &Settings, x: &Paths) -> Result<File> {
    ensure!(
        allowed(p, s, x)
            && s.roots
                .iter()
                .any(|r| p.starts_with(r) && p != Path::new(r)),
        "Outside allowed folders"
    );
    let f = open_safe(p, false)?;
    ensure!(
        stamp(&f.metadata()?) == expected,
        "File changed. Rescan and review again."
    );
    Ok(f)
}
