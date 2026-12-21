# Sift

Sift is a Windows desktop app for sorting a messy folder. Preview files, compare exact duplicates, then move, rename or recycle the items you choose. Scanning and previews run locally. Sift doesn't upload files or watch folders in the background.

## Quick Sweep

Choose a folder and start with **All files**, **Exact duplicates**, **Large files** or **Old files**. Click a row to preview it, or use the checkboxes to build a selection. In a duplicate group, select all except the newest or oldest copy, then review the selection before recycling.

![Quick Sweep showing file categories, a list of downloads and a text preview](docs/screenshots/sweep.png)

**Smart rules** match files in order. The first matching enabled rule wins. Check the preview before choosing Apply or Apply all. Rules run manually.

## Rapid Triage

Switch to **Rapid Triage** to review one file at a time. Pin up to nine destination folders. Press the number beside a folder to move the current file there immediately.

![Rapid Triage showing a file preview, metadata and three numbered destinations](docs/screenshots/rapid.png)

Both screenshots show the Sift interface with sample data.

| Where | Shortcut | Action |
| --- | --- | --- |
| Both views | Ctrl+Z | Undo the latest move batch or rename |
| Both views | Alt+Left | Return to the previous location or view |
| Quick Sweep | ↑ / ↓ | Preview the previous or next file |
| Quick Sweep | Shift+click | Select a range |
| Rapid Triage | ← / → | Go back or forward in the queue |
| Rapid Triage | 1–9 | Move to a pinned destination |
| Rapid Triage | K | Keep this file in place for this session |
| Rapid Triage | S | Send this file to the end of the queue |
| Rapid Triage | R | Edit the filename |
| Rapid Triage | Delete | Send the current file to the Recycle Bin |

## Recovery and privacy

- **Undo** works across folders during the session. To restore recycled items, click **Recycled** in the toolbar and choose **Open Recycle Bin**. The byte count measures files sent there. Disk space may still be occupied.
- The same menu holds the latest 50 notifications until you close Sift. Keep marks are specific to the folder.
- Moves into an existing folder flatten subfolders. Name collisions get a suffix such as `report (1).pdf`. Renames reject conflicting names.
- **Empty folders** checks nested directories even when file scanning is top-level. With **Skip OS junk** on, folders containing only `desktop.ini`, `Thumbs.db` or `.DS_Store` also qualify.
- Sift saves settings, pins, rules and recent paths in `%APPDATA%\com.sift.app\config.json`. **Settings → Clear recent folders** removes saved recents. Quick picks and pins remain available.

## Install on Windows x64

1. Open [Releases](https://github.com/kazutokei/sift/releases). If no build is published yet, follow the source instructions below.
2. Download either the MSI or the NSIS `-setup.exe` and the matching `SHA256SUMS.txt`. The workflow produces unsigned installers.
3. In PowerShell, run `Get-FileHash -Algorithm SHA256 .\installer.msi` using the downloaded filename. Compare the result with the entry for that file before running the installer.
4. Complete setup and use the folder access check on a local folder. Reopen it from **Settings → Privacy, terms & access check**.

## Build from source

Use Windows with Git, Node.js 22.x (tested with 22.23.5), npm, stable Rust with the MSVC toolchain, Visual Studio 2022 Build Tools with Desktop development with C++, the Windows SDK and WebView2 Runtime.

```powershell
git clone https://github.com/kazutokei/sift.git
cd sift
npm ci
npm run tauri dev
```

Close the development window before running Rust checks or packaging to release the Cargo build lock.

```powershell
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --bundles msi,nsis
```

Find the installers under `src-tauri/target/release/bundle/msi/` and `src-tauri/target/release/bundle/nsis/`.

## Release builds

Run **Windows release** manually in GitHub Actions for a test build. Download the `sift-windows-x64` artifact to inspect both installers and their checksums. Manual runs never publish.

To publish, align the versions in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, refresh both lockfiles and push a matching tag such as `v0.1.0`. The [workflow](.github/workflows/release.yml) runs both test suites, builds the installers and verifies the checksums before creating a public GitHub Release.
