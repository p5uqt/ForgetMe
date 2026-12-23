# Architecture

## Process boundaries

The Linux entry point in src-tauri/src/main.rs creates the XDG paths, migrates SQLite and registers the request command. The main window has no filesystem or shell plugin permissions. Tauri IPC accepts an operation and typed JSON fields. Only the Rust dispatcher translates file IDs into original paths. GTK folder selection runs on the main thread. Other commands use Tokio blocking workers. Preview concurrency is capped by a semaphore.

React uses Zustand for navigation, scan state and settings. The services layer invokes Tauri. Pages query bounded results on demand, discard stale responses and virtualize the current file page with TanStack Virtual. ECharts loads lazily. Motion handles card offsets, tilt, visual feedback and spring return. Inter and the SVG logo are local assets. src/locales holds shared labels, with inline three-language strings near controls.

## Index lifecycle

1. A writer gate separates scans from mutations in this process. The scanner holds one transaction. WAL readers keep seeing the last committed snapshot. An atomic control flag is checked during traversal, hashing and SQLite progress callbacks. The UI polls only during an active scan.
2. WalkDir skips symlinks, protected trees and optional hidden paths. Paths use SQLite BLOBs and separate lossy display strings. Metadata fingerprints include device, inode, logical size, mtime and ctime with nanoseconds. A changed fingerprint creates a new ID so an old deletion decision cannot silently transfer to changed content.
3. Cached prepared statements update unchanged files and insert new ones. Directory totals roll up from descendants to parents. Unseen entries are removed from the index. This is an incremental metadata and hash cache with full traversal. It does not rely on a filesystem watcher.
4. Duplicate detection considers nonempty equal-size candidates, collapses device/inode pairs, compares 4 KiB head/middle/tail fingerprints, then streams BLAKE3 in 64 KiB chunks. A local Rayon pool processes batches of 128. The low-power setting limits workers to one and inserts I/O delays. Optional dHash uses a 9×8 grayscale sample, four 16-bit buckets and a Hamming distance threshold of five. It is approximate, caps comparisons and excludes exact duplicate groups.
5. SQL computes version flags and exact group counts. The score module records raw factor contributions in order. Size provides a separate tie-breaker. Scanner snapshots include selected roots, disk capacity, available space, downloads and category sizes. The initial scan is excluded from monthly new-entry counts. Changed entries may be counted again.
6. The final transaction commit makes all results visible together. A scan cancelled before commit rolls back. A detached or unreadable root can fail the scan. Individual inaccessible children increment an error counter and can disappear from the new view.

## Decisions and recovery

Migration 001 creates the index, directories, projects, checksums, duplicate groups, decisions, history, queue, sessions, statistics, exclusions and settings. Favorites, deferred items and capsules are filtered views of the single current decision per file. Migration 002 adds ordering indexes, monthly counts and triggers for pending duplicate protection. PRAGMA user_version tracks the schema.

The queue stores ordered file IDs. Review loads the next three rows. Goal mode ranks duplicate candidates, score bands, logical size and age, excluding protected decisions and one representative per exact group. It is a greedy suggestion, with no physical-space guarantee. History stores prior decisions for undo. Session counters are persisted periodically. Decisions and source files have separate lifetimes.

The trash manager writes an exclusive .trashinfo record, verifies directory and file descriptors, and uses RENAME_NOREPLACE for same-volume moves. Restore verifies the stored fingerprint and original allowed path. Filesystem rename and SQLite commit cannot form one atomic transaction. See SECURITY.md for recovery.

## Platforms

The query model, scoring and UI are independent of GTK. Porting requires platform-specific path encoding, metadata identity and allocation, mount enumeration, autostart, native pickers, preview process limits, secure opens, trash and restore. Unix APIs are currently compiled directly. No Windows or macOS build is claimed.
