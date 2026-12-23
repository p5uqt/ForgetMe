# Data safety

ForgetMe does not perform permanent file deletion. A swipe updates SQLite. Moving a file requires an existing pending decision and confirmation. The Rust side checks the current allowlist, excluded and protected paths, link count and fingerprint, using openat2 with RESOLVE_NO_SYMLINKS. No root permissions are needed. The scan skips /proc, /sys, /dev, /run, /boot, /etc, /usr, /var, /root, private key/password directories, app storage and trash directories. Explicit external-volume support permits selected mounts under /run/media. Hidden traversal is off by default. Git inspection uses bounded reads of metadata only.

Favorites must first be unmarked. Hard-linked files are blocked from trash operations. Exact duplicate groups keep a survivor, with a fresh byte comparison before moving. A missing or changed survivor can invalidate the pending decision. Similar images and document versions are never used as proof of content equality.

The application supports the current user's home FreeDesktop Trash. It checks ownership and permissions and creates the descriptor exclusively. A failed rename leaves the source in place. It never falls back to unlinking source data. Restore cannot overwrite a new file. If a crash or disk error occurs after the move but before the history commit, use the desktop Trash and rescan. Clearing history or the index does not empty Trash. A confirmed batch can partially succeed.

## Limits of the trust model

- Use ordinary user-owned trees. Concurrent hostile renames, bind mounts and another process with the same user privileges are outside the guarantee. A narrow race remains between the last identity check and rename. Keep backups. Do not grant broad write access to your data or Trash.
- The webview is the local trusted UI. It can submit settings, including roots, and confirmation commands. There is no remote control API. Do not load untrusted plugins, run arbitrary code in developer tools or expose the development server to other users. Review imported settings before saving.
- Preview runs local decoders with limited CPU, address space, output and wall time. It passes input via descriptors, restricts FFmpeg formats and protocols, and never executes project scripts or extracts archives. Decoder processes are not a full security sandbox. Keep FFmpeg, libarchive, 7zip, Poppler and WebKitGTK updated. Opening a file explicitly via xdg-open delegates to installed applications.
- SQLite contains plaintext file names, metadata, decisions and fingerprints. The app uses private XDG directories. Clearing rows does not guarantee forensic erasure of WAL pages or snapshots. Disabling history purges ordinary action records at session finish. Active undo, restore records and measurement snapshots have separate lifetimes.
- Files with invalid UTF-8 names can look alike. Confirm uncertain paths in the system file manager. Logical size is not a reliable estimate of physical space reclaimed.

Report security issues privately to the maintainers. Include the affected version, operating system and minimal steps using only synthetic paths. Never share your real index or sensitive filenames.
