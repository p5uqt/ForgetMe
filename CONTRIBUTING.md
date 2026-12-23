# Contributing

Use the Arch setup and checks in README.md. Format React with `npm run format` and Rust with `cd src-tauri && cargo fmt`. Keep UI strings in Russian, Ukrainian and English. Keep runtime assets local and document any new native dependencies.

Use a new sequential migration when changing stored data and test upgrades. Never trust a displayed path as a filesystem identity. Add tests for denial paths as well as success. Use a fresh temporary tree and override all application and Trash paths in file-operation tests. Never point tests at a user's home directory or desktop Trash.

For interface changes, build the frontend, run scripts/ui-test.sh with Chromium and inspect the generated screenshots. For performance changes, report the file count, size distribution, filesystem, build profile and both initial and warm runs. Update PROGRESS.md with unverified limitations.
