use super::*;
use anyhow::Result;
use serde_json::{json, Value};
use settings::*;
use std::{
    fs,
    os::unix::{ffi::OsStrExt, fs::symlink},
    path::PathBuf,
    sync::{atomic::Ordering, Arc},
};
struct Fixture {
    _temp: tempfile::TempDir,
    dir: PathBuf,
    app: Arc<commands::App>,
    s: Settings,
}
impl Fixture {
    fn new() -> Result<Self> {
        let tmp = tempfile::Builder::new()
            .prefix("forgetme-test-")
            .tempdir_in("/tmp")?;
        let root = tmp.path();
        let dir = root.join("дані #100%");
        for d in [
            &dir,
            &root.join("data"),
            &root.join("conf"),
            &root.join("cache"),
        ] {
            fs::create_dir(d)?
        }
        let paths = Paths {
            db: root.join("data/index.sqlite"),
            config: root.join("conf"),
            cache: root.join("cache"),
            home: root.to_owned(),
            trash: root.join("Trash"),
        };
        let app = Arc::new(commands::App::new(paths)?);
        let s = Settings {
            roots: vec![dir.to_string_lossy().into_owned()],
            ..Default::default()
        };
        app.dispatch("save", json!({"settings":s}))?;
        Ok(Self {
            _temp: tmp,
            dir,
            app,
            s,
        })
    }
    fn scan(&self) -> Result<()> {
        scanner::run(&self.app.paths, &self.s, &scanner::Control::default())
    }
    fn call(&self, op: &str, v: Value) -> Result<Value> {
        self.app.dispatch(op, v)
    }
    fn file(&self, name: &str) -> Result<i64> {
        Ok(
            self.call("list", json!({"filters":{"q":name}}))?["items"][0]["id"]
                .as_i64()
                .unwrap(),
        )
    }
}
#[test]
fn score_bounds() {
    for days in [-20, 0, 365, 730, 2000] {
        let (score, f) =
            forget_score::calculate(days, days, [true; 5], 30, Settings::default().weights);
        assert!((0..=100).contains(&score));
        assert!(f[0] <= 55)
    }
    assert_eq!(forget_score::calculate(0, 0, [false; 5], 0, [100; 7]).0, 0)
}
#[test]
fn paths_and_duplicates() -> Result<()> {
    let f = Fixture::new()?;
    let p = &f.dir;
    fs::write(p.join("Архів.txt"), b"abc")?;
    fs::write(p.join("two"), b"abc")?;
    fs::hard_link(p.join("two"), p.join("three"))?;
    symlink(p, p.join("loop"))?;
    symlink(p.join("two"), p.join("alias"))?;
    fs::write(p.join(".hidden"), b"abc")?;
    fs::write(p.join(std::ffi::OsStr::from_bytes(b"a\xff")), b"def")?;
    f.scan()?;
    let a = f.call("stats", json!({}))?;
    assert_eq!(a["n"], 4);
    assert_eq!(a["duplicates"]["n"], 1);
    assert_eq!(f.call("groups", json!({}))?[0]["n"], 2);
    let id = f.file("АРХІВ")?;
    assert_eq!(f.call("preview", json!({"id":id}))?["text"], "abc");
    f.scan()?;
    assert_eq!(id, f.file("Архів")?);
    assert!(f
        .call("decide", json!({"id":f.file("two")?,"action":"pending"}))
        .is_err());
    Ok(())
}
#[test]
fn session_undo_favorite() -> Result<()> {
    let f = Fixture::new()?;
    fs::write(f.dir.join("a"), b"one")?;
    f.scan()?;
    let id = f.file("a")?;
    f.call("start", json!({}))?;
    f.call("decide", json!({"id":id,"action":"favorite"}))?;
    assert!(f
        .call("decide", json!({"id":id,"action":"pending"}))
        .is_err());
    let app = Arc::new(commands::App::new(f.app.paths.clone())?);
    assert_eq!(app.dispatch("boot", json!({}))?["session"]["seen"], 1);
    app.dispatch("undo", json!({}))?;
    assert_eq!(f.call("boot", json!({}))?["session"]["left"], 1);
    Ok(())
}
#[test]
fn changed_missing_and_replaced_parent() -> Result<()> {
    let f = Fixture::new()?;
    let p = f.dir.join("one");
    fs::write(&p, "a")?;
    f.scan()?;
    let id = f.file("one")?;
    f.call("decide", json!({"id":id,"action":"pending"}))?;
    fs::write(&p, "b")?;
    assert!(f.call("trash", json!({"id":id,"confirmed":true})).is_err());
    assert_eq!(fs::read(&p)?, b"b");
    f.scan()?;
    assert_eq!(f.call("boot", json!({}))?["session"]["pending"], 0);
    let id = f.file("one")?;
    let moved = f.dir.with_extension("moved");
    fs::rename(&f.dir, &moved)?;
    assert!(f.call("preview", json!({"id":id})).is_err());
    symlink(moved, &f.dir)?;
    assert!(f.call("preview", json!({"id":id})).is_err());
    Ok(())
}
#[test]
fn duplicate_trash_restore() -> Result<()> {
    let f = Fixture::new()?;
    for n in ["one", "two"] {
        fs::write(f.dir.join(n), "123")?;
    }
    f.scan()?;
    let id = f.file("one")?;
    let b = f.file("two")?;
    f.call("decide", json!({"id":id,"action":"pending"}))?;
    assert!(f
        .call("decide", json!({"id":b,"action":"pending"}))
        .is_err());
    assert!(f.call("trash", json!({"id":id})).is_err());
    f.call("trash", json!({"id":id,"confirmed":true}))?;
    assert!(!f.dir.join("one").exists());
    assert!(f.dir.join("two").is_file());
    let h = f.call("history", json!({}))?[0]["id"].clone();
    f.call("restore", json!({"id":h}))?;
    assert_eq!(fs::read(f.dir.join("one"))?, b"123");
    Ok(())
}
#[test]
fn protected_and_cancel() -> Result<()> {
    let mut f = Fixture::new()?;
    f.s.hidden = true;
    for p in [
        &f.app.paths.home.join(".ssh"),
        &f.app.paths.trash,
        &f.app.paths.db,
        &PathBuf::from("/proc"),
        &PathBuf::from("/etc"),
    ] {
        assert!(!security::allowed(p, &f.s, &f.app.paths))
    }
    fs::write(f.dir.join("one"), "a")?;
    f.scan()?;
    let ctl = scanner::Control::default();
    ctl.flag.store(2, Ordering::Relaxed);
    assert!(scanner::run(&f.app.paths, &f.s, &ctl).is_err());
    assert_eq!(f.call("list", json!({}))?["count"], 1);
    Ok(())
}
#[test]
fn project_map_and_versions() -> Result<()> {
    let f = Fixture::new()?;
    fs::create_dir(f.dir.join("target"))?;
    for file in [
        "target/a",
        "Cargo.toml",
        "report_final_REAL.docx",
        "report.docx",
    ] {
        fs::write(f.dir.join(file), file)?
    }
    f.scan()?;
    assert_eq!(f.call("projects", json!({}))?[0]["build"], 8);
    assert_eq!(f.call("groups", json!({"mode":"versions"}))?[0]["n"], 2);
    let root = f.call("map", json!({"roots":true}))?;
    assert_eq!(
        root["entries"][0]["size"],
        f.call("stats", json!({}))?["bytes"]
    );
    Ok(())
}
#[test]
#[ignore]
fn benchmark() -> Result<()> {
    let f = Fixture::new()?;
    let n = if std::env::var_os("FORGETME_BENCH_LARGE").is_some() {
        100000
    } else {
        10000
    };
    for i in 0..n {
        let dir = f.dir.join((i / 100).to_string());
        fs::create_dir_all(&dir)?;
        fs::write(
            dir.join(format!("{i}.txt")),
            format!("id{:08}", i % (n * 9 / 10)),
        )?;
    }
    for pass in 1..=2 {
        let start = std::time::Instant::now();
        f.scan()?;
        println!("pass {pass}: {:?}", start.elapsed());
    }
    let stats = f.call("stats", json!({}))?;
    assert_eq!(stats["n"], n);
    assert_eq!(stats["duplicates"]["n"], n / 10);
    let start = std::time::Instant::now();
    f.call("start", json!({}))?;
    println!("queue: {:?}", start.elapsed());
    let start = std::time::Instant::now();
    for _ in 0..50 {
        f.call(
            "list",
            json!({"filters":{"collection":"queue","sort":"position"}}),
        )?;
    }
    println!("50 card-page reads: {:?}", start.elapsed());
    Ok(())
}

#[test]
fn preview_media_and_hash() -> Result<()> {
    let mut f = Fixture::new()?;
    let img = include_bytes!("../icons/icon.png");
    fs::write(f.dir.join("poster.png"), img)?;
    fs::write(
        f.dir.join("poster2.png"),
        include_bytes!("../icons/128x128.png"),
    )?;
    f.s.similar = true;
    f.scan()?;
    let id = f.file("poster.png")?;
    let v = f.call("preview", json!({"id":id}))?;
    assert!(v["src"].as_str().unwrap().starts_with("data:image/jpeg"));
    assert!(f.app.ctl.progress.lock().unwrap().stage.is_empty());
    Ok(())
}
#[test]
fn deadline_and_goal() -> Result<()> {
    let f = Fixture::new()?;
    for i in 0..20 {
        fs::write(f.dir.join(format!("{i}.txt")), format!("item{i}"))?
    }
    f.scan()?;
    let id = f.file("0.txt")?;
    f.call(
        "decide",
        json!({"id":id,"action":"capsule","until":database::now()+86400}),
    )?;
    f.call("start", json!({"mode":"goal","target":10}))?;
    assert_eq!(f.call("boot", json!({}))?["session"]["left"], 2);
    f.call("start", json!({}))?;
    assert_eq!(f.call("boot", json!({}))?["session"]["left"], 19);
    Ok(())
}
#[test]
#[ignore]
fn ui_driver() -> Result<()> {
    use std::io::{BufRead, Write};
    let f = Fixture::new()?;
    let c = database::open(&f.app.paths.db)?;
    c.execute("delete from settings", [])?;
    let dt = std::time::SystemTime::now() - std::time::Duration::from_secs(86400 * 910);
    for (name, data) in [
        (
            "Downloads/Архив проекта.txt",
            "Заметки по проекту\n\nПервая версия, наброски и материалы.",
        ),
        ("Documents/Идеи.txt", "Идеи для поездки"),
        ("Documents/Идеи_final.txt", "Идеи для поездки и планы"),
        ("Code/Cargo.toml", "[package]\nname = 'test'"),
        ("Code/target/log.txt", "build log"),
        ("Code/example.rs", "fn main() { println!(\"hello\"); }"),
    ] {
        let p = f.dir.join(name);
        fs::create_dir_all(p.parent().unwrap())?;
        fs::write(&p, data)?;
        fs::File::options().write(true).open(p)?.set_modified(dt)?;
    }
    for name in ["Downloads/Иконка.png", "Documents/Иконка.png"] {
        let p = f.dir.join(name);
        fs::write(&p, include_bytes!("../icons/icon.png"))?;
        fs::File::options().write(true).open(p)?.set_modified(dt)?;
    }
    println!("READY");
    std::io::stdout().flush()?;
    for line in std::io::stdin().lock().lines() {
        let v: Value = serde_json::from_str(&line?)?;
        let op = v["op"].as_str().unwrap();
        if op == "save" {
            assert_eq!(v["payload"]["settings"]["roots"], json!(f.s.roots));
        }
        assert!(!matches!(op, "autostart" | "open"));
        let result = if op == "pick" {
            Ok(json!(f.dir))
        } else {
            f.call(op, v["payload"].clone())
        };
        let reply = match result {
            Ok(data) => json!({"data":data}),
            Err(e) => json!({"error":e.to_string()}),
        };
        println!("REPLY {reply}");
        std::io::stdout().flush()?;
    }
    Ok(())
}

#[test]
fn vanished_keeper_invalidates_queue() -> Result<()> {
    let f = Fixture::new()?;
    fs::write(f.dir.join("one"), "same")?;
    fs::write(f.dir.join("two"), "same")?;
    f.scan()?;
    let id = f.file("one")?;
    f.call("decide", json!({"id":id,"action":"pending"}))?;
    fs::rename(f.dir.join("two"), f._temp.path().join("away"))?;
    f.scan()?;
    assert_eq!(f.call("boot", json!({}))?["session"]["pending"], 0);
    assert!(f.call("trash", json!({"id":id,"confirmed":true})).is_err());
    assert!(f.dir.join("one").exists());
    Ok(())
}
#[test]
fn failed_restore_does_not_overwrite() -> Result<()> {
    let f = Fixture::new()?;
    let p = f.dir.join("old");
    fs::write(&p, "a")?;
    f.scan()?;
    let id = f.file("old")?;
    f.call("decide", json!({"id":id,"action":"pending"}))?;
    f.call("trash", json!({"id":id,"confirmed":true}))?;
    let log = f.call("history", json!({}))?[0]["id"].clone();
    fs::write(&p, "new")?;
    assert!(f.call("restore", json!({"id":log})).is_err());
    assert_eq!(fs::read(p)?, b"new");
    Ok(())
}
#[test]
fn byte_comparison_and_sparse_allocation() -> Result<()> {
    let f = Fixture::new()?;
    for name in ["a.bin", "b.bin"] {
        let p = f.dir.join(name);
        fs::File::create(p)?.set_len(4 * 1024 * 1024)?;
    }
    f.scan()?;
    let list = f.call("list", json!({}))?;
    assert_eq!(list["items"][0]["copies"], 1);
    assert!(list["items"][0]["allocated"].as_u64().unwrap() < 4 * 1024 * 1024);
    let a = fs::File::open(f.dir.join("a.bin"))?;
    let b = fs::OpenOptions::new()
        .write(true)
        .open(f.dir.join("b.bin"))?;
    std::os::unix::fs::FileExt::write_at(&b, b"x", 32768)?;
    assert!(!duplicate_finder::equal(
        &a,
        &fs::File::open(f.dir.join("b.bin"))?
    )?);
    f.scan()?;
    assert_eq!(f.call("stats", json!({}))?["duplicates"]["n"], 0);
    Ok(())
}
#[test]
fn generated_audio_video_archive() -> Result<()> {
    use std::process::Command;
    let f = Fixture::new()?;
    for (name, input) in [
        ("a.wav", "sine=frequency=440:duration=2"),
        ("b.mp4", "color=c=blue:s=128x128:d=2"),
    ] {
        let status = Command::new("ffmpeg")
            .current_dir(&f.dir)
            .args(["-nostdin", "-v", "error", "-f", "lavfi", "-i", input, name])
            .status()?;
        assert!(status.success());
    }
    let status = Command::new("bsdtar")
        .current_dir(&f.dir)
        .args(["-cf", "sample.zip", "--format", "zip", "a.wav"])
        .status()?;
    assert!(status.success());
    f.scan()?;
    for (name, key, prefix) in [
        ("a.wav", "audio", "data:audio/wav"),
        ("b.mp4", "src", "data:image/jpeg"),
        ("sample.zip", "text", "a.wav"),
    ] {
        let data = f.call("preview", json!({"id":f.file(name)?,"at":1}))?;
        assert!(data[key].as_str().unwrap().starts_with(prefix));
    }
    Ok(())
}
#[test]
fn local_commit_and_dirty_index() -> Result<()> {
    use std::io::Write;
    let f = Fixture::new()?;
    let g = f.dir.join(".git");
    fs::create_dir_all(g.join("objects/aa"))?;
    fs::write(g.join("HEAD"), "a".repeat(40))?;
    let mut encoder = flate2::write::ZlibEncoder::new(
        fs::File::create(g.join("objects/aa").join("a".repeat(38)))?,
        flate2::Compression::default(),
    );
    encoder.write_all(b"commit 42\0tree 0\ncommitter Test <test> 1612345678 +0000\n\nmsg")?;
    encoder.finish()?;
    let mut index = b"DIRC\0\0\0\x02\0\0\0\x01".to_vec();
    index.extend([0u8; 62]);
    index.extend(b"file.rs\0\0\0");
    fs::write(g.join("index"), index)?;
    fs::write(f.dir.join("file.rs"), "pub fn hello() {}")?;
    f.scan()?;
    let projects = f.call("projects", json!({}))?;
    assert_eq!(projects[0]["dirty"], "changed");
    assert_eq!(projects[0]["git"], 1612345678);
    Ok(())
}

#[test]
fn clear_history_cannot_resurrect_a_stale_file() -> Result<()> {
    let f = Fixture::new()?;
    let old = f.dir.join("a");
    fs::write(&old, "123")?;
    f.scan()?;
    f.call("clearHistory", json!({}))?;
    fs::rename(&old, f._temp.path().join("moved"))?;
    f.scan()?;
    assert_eq!(f.call("list", json!({}))?["count"], 0);
    Ok(())
}
#[test]
fn paused_scan_keeps_snapshot_and_cancel_rolls_back() -> Result<()> {
    let f = Fixture::new()?;
    fs::write(f.dir.join("a"), "a")?;
    f.scan()?;
    for i in 0..700 {
        fs::write(f.dir.join(i.to_string()), format!("{i}"))?
    }
    let mut settings = f.s.clone();
    settings.delay = 45;
    f.call("save", json!({"settings":settings}))?;
    f.call("scan", json!({}))?;
    f.call("control", json!({"mode":"pause"}))?;
    assert_eq!(f.call("progress", json!({}))?["paused"], true);
    assert_eq!(f.call("list", json!({}))?["count"], 1);
    f.call("control", json!({"mode":"resume"}))?;
    for _ in 0..200 {
        if f.call("progress", json!({}))?["files"].as_i64().unwrap() > 0 {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    f.call("control", json!({"mode":"cancel"}))?;
    for _ in 0..200 {
        if f.call("progress", json!({}))?["stage"] == "" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert_eq!(f.call("progress", json!({}))?["error"], "cancelled");
    assert_eq!(f.call("list", json!({}))?["count"], 1);
    Ok(())
}
