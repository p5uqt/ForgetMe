use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    fs::File,
    io::Read,
    os::unix::process::CommandExt,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
pub fn run(f: &File, tool: &str, args: &[&str], limit: usize) -> Result<Vec<u8>> {
    use std::io::{Seek, SeekFrom};
    let mut input = f.try_clone()?;
    input.seek(SeekFrom::Start(0))?;
    let mut cmd = Command::new(format!("/usr/bin/{tool}"));
    cmd.args(args)
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .current_dir("/")
        .env_remove("FFREPORT");
    // Only async-signal-safe syscalls between fork and exec.
    unsafe {
        cmd.pre_exec(|| {
            for (resource, max) in [
                (libc::RLIMIT_AS, 1024 * 1024 * 1024),
                (libc::RLIMIT_CPU, 10),
                (libc::RLIMIT_FSIZE, 0),
            ] {
                let lim = libc::rlimit {
                    rlim_cur: max,
                    rlim_max: max,
                };
                if libc::setrlimit(resource, &lim) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
            }
            Ok(())
        });
    }
    let mut child = cmd.spawn().with_context(|| format!("{tool} unavailable"))?;
    let out = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut data = vec![];
        out.take(limit as u64).read_to_end(&mut data).map(|_| data)
    });
    let start = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait()? {
            break s;
        }
        if start.elapsed() > Duration::from_secs(12) {
            let _ = child.kill();
            child.wait()?;
            anyhow::bail!("{tool} timeout")
        }
        thread::sleep(Duration::from_millis(20))
    };
    let data = reader.join().map_err(|_| anyhow::anyhow!("reader"))??;
    ensure!(
        !data.is_empty() && (status.success() || data.len() == limit),
        "{tool}: unsupported or damaged file"
    );
    Ok(data)
}
pub fn uri(mime: &str, data: &[u8]) -> String {
    format!("data:{mime};base64,{}", STANDARD.encode(data))
}
const FORMATS:&str="png_pipe,jpeg_pipe,webp_pipe,gif,bmp_pipe,avif,mov,matroska,webm,avi,mp3,flac,wav,ogg,image2pipe";
pub fn media(f: &File, args: &[&str], limit: usize) -> Result<Vec<u8>> {
    let mut opts = vec![
        "-nostdin",
        "-v",
        "error",
        "-threads",
        "1",
        "-filter_threads",
        "1",
        "-protocol_whitelist",
        "fd",
        "-format_whitelist",
        FORMATS,
        "-i",
        "fd:",
        "-threads",
        "1",
    ];
    opts.extend_from_slice(args);
    run(f, "ffmpeg", &opts, limit)
}
pub fn thumb(f: &File, at: u64) -> Result<String> {
    Ok(uri(
        "image/jpeg",
        &media(
            f,
            &[
                "-ss",
                &at.to_string(),
                "-frames:v",
                "1",
                "-vf",
                "scale=960:640:force_original_aspect_ratio=decrease",
                "-f",
                "image2pipe",
                "-vcodec",
                "mjpeg",
                "pipe:1",
            ],
            2_000_000,
        )?,
    ))
}
pub fn probe(f: &File) -> Result<serde_json::Value> {
    let data = run(
        f,
        "ffprobe",
        &[
            "-v",
            "error",
            "-protocol_whitelist",
            "fd",
            "-format_whitelist",
            FORMATS,
            "-show_entries",
            "format=duration:format_tags=artist,title,album",
            "-of",
            "json",
            "fd:",
        ],
        65536,
    )?;
    Ok(serde_json::from_slice::<serde_json::Value>(&data)?["format"].take())
}
