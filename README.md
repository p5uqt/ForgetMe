# ForgetMe

[Русская инструкция](README_RU.md) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md) · [Progress and measurements](PROGRESS.md)

A local Tauri 2 desktop app for reviewing old files and duplicate copies. Built for Arch Linux and Wayland. Rust, SQLite, React and TypeScript. Russian by default, with Ukrainian and English in Settings. No accounts, analytics service, ads or runtime network dependency. This is a preview release.

![Overview of a real scan of a temporary test folder](docs/screenshots/overview.png)

## Run

From this prepared workspace, use `./scripts/run.sh`. The local launcher can supply WebKitGTK via a read-only Bubblewrap overlay on machines with the matching libraries extracted in `.local/usr`. Source checkouts do not include binaries, this local dependency tree or generated indexes.

On an up-to-date Arch installation, from the project root

```bash
./scripts/install-arch.sh
./scripts/build.sh
./scripts/run.sh
```

Review the install script first. It invokes pacman with sudo for build tools, Rust, Node.js, npm, GTK 3, WebKitGTK 4.1, media and archive helpers, then runs npm ci and cargo fetch as the current user. Never run the app as root. The initial dependency download needs network access. A compatible installation can build offline after caching dependencies.

If all other dependencies are present and only WebKitGTK is missing, the tested workspace uses `./scripts/local-webkit.sh`, `npm ci` and `cargo fetch --locked --manifest-path src-tauri/Cargo.toml`. This helper downloads packages from Arch mirrors, verifies hashes from the local sync database and extracts into the project. It needs curl, bsdtar, Bubblewrap and unprivileged overlay mounts. The local copy is not automatically updated.

- `./scripts/dev.sh` runs Vite on localhost port 1420 and Tauri. Running Vite alone will not provide native commands.
- `./scripts/build.sh` produces `src-tauri/target/release/forgetme`. Run directly if system WebKitGTK is installed.
- `./scripts/arch-package.sh -si` creates a source snapshot, builds with packaging/PKGBUILD, resolves dependencies and installs using makepkg. Omit -si for build only. Only use trusted local sources. The snapshot hash is skipped for this local development package. The installed command is `forgetme`.
- `./scripts/build.sh --appimage` requests Tauri AppImage bundling. First use may need downloads of linuxdeploy and related tools. Portability across distributions is unverified.

## Review files

Choose folders and depth in the three-step onboarding. No scan runs before you request one. An interrupted scan rolls back. A successful scan replaces the current scope. Settings that affect indexing and weights take effect on the next scan. The stats and disk charts start with real observations.

Open Review for normal, timed or target-size sessions. Left queues the file for Trash, right keeps it, up favorites it and down defers for one day. Arrow keys mirror the gestures. Space expands a preview, Enter opens the default application, Ctrl+L opens the parent folder, Ctrl+Z undoes a decision and Escape leaves review. Ctrl+K searches files, collections and commands. A time capsule only stores a date. Eligible items return in a new session. Check the paths on the confirmation screen before moving a page of up to 100 files. A failure stops the batch, leaving earlier successful moves in History.

![Review](docs/screenshots/review.png)

## How to interpret results

Forget Score is an additive 0–100 review priority. Up to 55 points come from 730 days without modification, up to 8 from 1095 days since creation. Downloads add 12, likely complete downloads 5 more, exact copies 18, temporary names 20, and newer document versions 10. Category preferences add between −15 and +15. A reliable recent access can reduce priority by 8. Size is a separate ordering signal. See the expanded preview for contributions and Settings for weights. Version grouping by filename is heuristic. Access time never proves a human read a file.

Disk allocation is estimated with filesystem blocks. Logical totals can count multiple hard link names. Btrfs compression, shared extents and snapshots prevent exact estimates. Trash still holds data. Differences between volume measurements include other processes. Forecasts require declining available space, equal capacity and at least five observations spanning 28 days.

## Storage and limits

- Database and working preferences live in `$XDG_DATA_HOME/forgetme/index.sqlite`. Exports go to `$XDG_CONFIG_HOME/forgetme/`. The cache directory is `$XDG_CACHE_HOME/forgetme/`. The bounded thumbnail LRU lives in memory. Defaults are ~/.local/share, ~/.config and ~/.cache. Autostart needs an XDG-compatible session manager.
- Only the home FreeDesktop Trash on the same volume is implemented. Cross-device operations fail closed. Restore from History and rescan. Clearing history removes in-app restore handles. Use your system Trash if necessary.
- Linux path bytes are kept intact. The native root picker requires UTF-8. Display text can be lossy for invalid byte sequences. Hidden paths are skipped by default. Hidden project dependencies require opting in. Git metadata detection is partial.
- FFmpeg and ffprobe provide stills, audio chunks of up to 60 seconds, tags, artwork and optional dHash. PDF rendering uses pdftoppm. Archive listing uses bsdtar and a gzip fallback via 7z. Codecs and supported archives depend on installed versions. Text and archive lists are capped at 64 KiB. Preview does not run scripts. Opening a file is a separate explicit action.
- The current target is Linux with openat2 and renameat2. See [security notes](SECURITY.md) before use on untrusted trees.

## Verify

```bash
source scripts/env.sh
npm run check
npm test
npm run build
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
./scripts/ui-test.sh
(cd src-tauri && FORGETME_BENCH_LARGE=1 cargo test benchmark -- --ignored --nocapture)
```

The Chromium integration test connects the built frontend to a test-only Rust command driver using temporary files and a private test trash directory. Screenshots under docs/screenshots are generated by this test. GitHub Actions builds the Arch binary. The MIT license covers project code. Dependencies retain their own licenses.
