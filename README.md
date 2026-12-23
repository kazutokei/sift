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

## Supported inline previews

Preview files directly inside Sift before deciding to keep, move, rename, or recycle — without opening external apps or locking files on Windows:

- **Images:** `.png`, `.jpg`, `.jpeg`, `.jfif`, `.jpe`, `.webp`, `.gif`, `.bmp`, `.ico`, `.cur`, `.svg`, `.avif`, `.apng`, `.heic`/`.heif` (with Windows HEIF codec), plus embedded previews for **Photoshop (`.psd`)** and **Camera RAW (`.cr2`, `.nef`, `.arw`, `.dng`)**.
- **PDF & Illustrator:** Inline canvas PDF viewer with page navigation and zoom for `.pdf` and PDF-compatible `.ai` files.
- **Office & Documents:** `.docx`, `.odt`, `.rtf`, `.xlsx`/`.ods` (multi-sheet table view), `.pptx`/`.odp` (slide cards), and quick text extract for legacy `.doc`/`.xls`/`.ppt`.
- **Tables & Markdown:** Scrollable table view for `.csv`/`.tsv` and rendered view for `.md`/`.mdx` (each with a **Raw text** toggle).
- **Fonts:** Live specimen preview for `.ttf`, `.otf`, `.woff`, and `.woff2`.
- **Media:** Inline video (`.mp4`, `.webm`, `.mov`, `.mkv`, `.m4v`, `.ogv`) and audio (`.mp3`, `.wav`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.opus`, `.weba`) players.
- **Archives & Packages:** File-list inspection without extracting for `.zip`, `.tar`, `.tar.gz`, `.tgz`, `.jar`, `.apk`, `.cbz`, `.epub`, `.vsix`, `.whl`, `.nupkg`, `.crx`, `.xpi`, `.mcpack`, `.mcworld`.
- **Text, Code & Misc:** Plain-text preview (capped at 64 KB) for code, configs, logs, diffs, subtitles (`.srt`, `.vtt`, `.ass`), emails (`.eml`), calendar invites (`.ics`), contacts (`.vcf`), and web shortcuts (`.url`).

## Recovery and privacy

- **Undo** works across folders during the session. To restore recycled items, click **Recycled** in the toolbar and choose **Open Recycle Bin**. The byte count measures files sent there. Disk space may still be occupied.
- The same menu holds the latest 50 notifications until you close Sift. Keep marks are specific to the folder.
- Moves into an existing folder flatten subfolders. Name collisions get a suffix such as `report (1).pdf`. Renames reject conflicting names.
- **Empty folders** checks nested directories even when file scanning is top-level (skipping `.git`, `.hg`, `.svn`, and `node_modules`). With **Skip OS junk** on, folders containing only `desktop.ini`, `Thumbs.db` or `.DS_Store` also qualify.
- File operations and previews are restricted to folders you explicitly open or pin, and **Open** blocks launching executable or script files (`.exe`, `.msi`, `.bat`, `.ps1`, etc.) directly — use **Explorer** instead.
- Multi-item bulk trash (Quick Sweep, Empty folders, and Smart rules) requires a two-click confirmation, and duplicate hashing skips OneDrive cloud-only placeholders so it won't trigger unwanted downloads.
- Sift saves settings, pins, rules and recent paths in `%APPDATA%\com.sift.app\config.json`. **Settings → Clear recent folders** removes saved recents. Quick picks and pins remain available.

## Install on Windows x64

1. Open [Releases](https://github.com/kazutokei/sift/releases) and choose the latest release.
2. Download either the MSI or the NSIS `-setup.exe` and the matching `SHA256SUMS.txt`. The workflow produces unsigned installers.
3. In PowerShell, run `Get-FileHash -Algorithm SHA256 .\installer.msi` using the downloaded filename. Compare the result with the entry for that file before running the installer.
4. Complete setup and use the folder access check on a local folder. Reopen it from **Settings → Privacy, terms & access check**.

## Troubleshooting

### Windows SmartScreen says "Windows protected your PC"
Because Sift is currently unsigned, Windows SmartScreen may show a warning the first time you run the installer. Verify the file's SHA-256 checksum against `SHA256SUMS.txt` first, then click **More info → Run anyway**.

### "Blocked by Windows Security or your antivirus" when recycling or moving files
Antivirus Ransomware Shield (Avast, AVG) or Windows **Controlled folder access** can block new desktop apps from modifying files in folders like **Downloads**, **Documents**, or **Pictures**.

1. In Sift, click **How to fix** on the notification (or open **Settings → Privacy, terms & access check**), run **Test access**, and click **Copy path** to copy `sift.exe`'s location (typically `%LOCALAPPDATA%\Sift\sift.exe`).
2. Allow that path in your security app:
   - **Avast / AVG:** **Menu → Settings → General → Blocked & Allowed apps → + Allow app → Select app path**.
   - **Windows Security:** **Virus & threat protection → Ransomware protection → Allow an app through Controlled folder access → + Add an allowed app → Browse all apps**.
3. **Tip (`AppData` is hidden):** In the file picker dialog, click the **File name** box at the bottom, press **Ctrl+V** to paste the copied path, and click **Open**.
4. Return to Sift and click **Test again** to confirm access works.

### A file won't move or recycle
Close any program that currently has the file open (such as a PDF viewer, Word, or media player) and try again. Recycled files can always be restored from **Recycled → Open Recycle Bin** in Sift's top bar.

## Build from source

Use Windows with Git, Node.js 22.x (tested with 22.23.5), npm, Rust `1.97.0` with the MSVC toolchain (pinned in `rust-toolchain.toml`), Visual Studio 2022 Build Tools with Desktop development with C++, the Windows SDK and WebView2 Runtime.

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
npm run tauri build -- --bundles msi,nsis -- --locked
```

Find the installers under `src-tauri/target/release/bundle/msi/` and `src-tauri/target/release/bundle/nsis/`.

## Release builds

Run **Windows release** manually in GitHub Actions for a test build. Download the `sift-windows-x64` artifact to inspect both installers and their checksums. Manual runs never publish.

To publish, align the versions in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, refresh both lockfiles and push a matching tag such as `v0.1.0`. The [workflow](.github/workflows/release.yml) runs both test suites, builds the installers and verifies the checksums before creating a public GitHub Release.

## License

Sift is released under the [MIT License](LICENSE).
