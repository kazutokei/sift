# Sift — Desktop File Triage App Design Doc

**Date:** 2026-12-21
**Status:** Draft (pending user approval)
**Working Name:** Sift (user can rename)
**Project Root:** `C:\Users\Kent John\.gemini\antigravity\scratch\file-triage`

---

## 1. Overview, Intent & Why

Users who impulsively download files, design/dev assets, archives, installers, and references quickly accumulate chaotic folders (`Downloads`, `Desktop`, etc.). Existing desktop tools each leave a gap:

- **Passive rule-based background sorters** (*Hazel*, *File Juggler*, *DropIt*) require maintaining brittle rules and silently move files behind the user's back.
- **AI auto-sorters** (*Sparkle*, open-source LLM sorters) can be slow, unpredictable, or make users nervous about handing file control to an algorithm.
- **Duplicate/junk finders** (*Czkawka*) help reclaim space by deleting, not deciding where assets belong.
- **Visual asset managers** (*Eagle*) pull files into a proprietary managed library rather than cleaning actual OS folders.

**Sift** is a fast, 100% local, human-in-the-loop desktop app where the user *sees* each file with an instant live preview and decides what happens to it. It combines two complementary workflows:

1. **Quick Sweep** — Group obvious clutter into deterministic buckets so you can bulk-delete or bulk-move easy wins in seconds.
2. **Rapid Triage** — Step through the remaining ambiguous files one by one with a large preview and single-keystroke actions.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Instant local folder scanning without UI freezes (including folders with 5,000+ files).
- Deterministic clutter buckets: Exact Duplicates, Installers, Archives, Large Files, Media & Assets, Documents, Other.
- Rich, fast, in-app previews: images, video, audio, PDFs, text/code (capped read), `.zip` contents (central directory only, no extraction), and clean metadata cards for everything else.
- One-click / single-keystroke triage actions: pinned destination folders (`1`–`9`), Trash, Keep, Skip, inline Rename, Open in default app, Show in Explorer.
- Strict file safety: Windows Recycle Bin deletion only, collision-safe moves and renames, cross-drive move fallback, and session Undo (`Ctrl+Z`) for moves and renames.

### Non-Goals (v1)
- Passive background folder-watching daemon or scheduled auto-sorting.
- Cloud storage sync or account sign-in.
- Proprietary managed asset library/database (files stay in normal OS folders).
- Built-in AI/LLM auto-sorting or renaming (keep a clean hook for v2).
- Perceptual/visual image similarity detection (v1 performs exact byte-level duplicate detection).

### Anti-Goals
- Permanent file deletion or silent overwrites.
- UI freezes on large folders, huge text/log files, or giant media files.
- Forcing rule configuration before the user can clean their first file.
- Cluttered enterprise file-manager chrome.

---

## 3. Constraints & Environment

- **Primary OS:** Windows 10/11 (cross-platform portable via Tauri v2 + Rust).
- **Local toolchains verified:** Node.js/npm and Rust (`cargo`/`rustc`).
- **Runtime:** 100% offline/local; no telemetry or network requests required.

---

## 4. Approaches Considered & Selected

| Approach | Summary | Trade-offs | Status |
| :--- | :--- | :--- | :--- |
| **Tauri v2 (Rust backend + React/TypeScript/Vite frontend)** | Multithreaded Rust handles scanning, 3-stage hashing, ZIP peeking, and Recycle Bin trash. React/TS renders the UI in Windows WebView2. | ~10–15 MB footprint, instant startup, low RAM, native-speed scanning. Slightly longer Rust compile times than pure JS. | **Selected** |
| **Electron (Node.js + React/TypeScript)** | Single language across frontend and backend, bundled Chromium media codecs, `shell.trashItem()`. | ~130+ MB installer, higher RAM usage, slower cold start for a quick-launch utility. | Rejected |
| **Local Web App (Node.js + Browser)** | Local HTTP backend opened in Chrome/Edge. | Zero desktop packaging overhead, but lacks native desktop window ergonomics and OS shell integration. | Rejected |

**Why Tauri v2:** Both Rust and Node.js are already installed on the target machine, and a file-cleaning utility benefits heavily from instant startup and non-blocking native filesystem throughput.

---

## 5. User Experience & Core Workflows

### Top Bar (Persistent)
- **Folder Picker** with quick-picks (`Downloads`, `Desktop`, `Documents`, plus recent folders) and native directory dialog.
- **View Toggle:** `Quick Sweep` | `Rapid Triage`.
- **Counters:** Remaining unreviewed file count and session reclaimed space.
- **Undo** button (`Ctrl+Z`) showing the count of undoable actions in the session (tooltip names the latest action, e.g. `Undo move (12 files)` or `Undo rename`).
- **Settings** popover (large-file threshold, "Include subfolders" toggle, skip OS junk toggle).

### Quick Sweep (Bulk Cleanup Mode)
- Displays summary cards for deterministic buckets:
  - **Exact Duplicates** (group count, total redundant files, reclaimable bytes)
  - **Installers** (`.exe`, `.msi`, `.msix`, `.dmg`)
  - **Archives** (`.zip`, `.rar`, `.7z`, `.tar.gz`, `.gz`)
  - **Large Files** (default `>= 100 MB`, user-configurable)
  - **Media & Assets** (images, video, audio, fonts, 3D/design files)
  - **Documents** (PDF, Office documents, text/code)
  - **Other** (everything not matched above)
- Note: A file can appear in **Exact Duplicates** and/or **Large Files** in addition to its primary type bucket; primary type buckets are mutually exclusive.
- Clicking a bucket opens a virtualized grid/list with:
  - Sort options: Newest, Oldest, Largest, Name.
  - Multi-select (`Click`, `Shift+Click`, `Ctrl+Click`, Select All).
  - Floating bulk action bar: `Move to...`, `Trash Selected`, `Triage These` (launches Rapid Triage scoped to the selected items or bucket).
- **Duplicates View:** Groups byte-identical files together with safe helper buttons (`Select all except newest`, `Select all except oldest`) so the user always reviews before clicking `Trash Selected`.

### Rapid Triage (One-by-One Focus Mode)
- **Left / Main Pane (~68%):**
  - Large live preview canvas centered cleanly with Prev/Next navigation (`Left`/`Right` arrows).
  - Zoom toggle for images; HTML5 playback controls for video/audio.
- **Right Inspector & Action Rail (~32%):**
  - Filename with inline rename (`R`).
  - Metadata: file size, image dimensions / media duration (when available), created/modified dates, full path.
  - Quick shell buttons: `Open File` (OS default app) and `Show in Explorer`.
  - **Pinned Destinations (`1`–`9`)** showing folder name, path tooltip, and hotkey badge; `+ Add Destination` opens a native folder picker. Users can also remove or reorder pinned destinations.
  - Primary action buttons: `[K] Keep` (marks reviewed for this session without moving), `[S] Skip` (moves item to end of the queue), `[Del] Trash` (moves to Windows Recycle Bin).
- **Flow:** Every action executes immediately, records to the session log/history, displays a concise toast notification, and advances smoothly to the next item.

### Preview Engine Rules *(Planner's Call)*
- **Images** (`png`, `jpg`, `jpeg`, `webp`, `gif`, `bmp`, `ico`, `svg`, `avif`) and **Video/Audio** (`mp4`, `webm`, `mov`, `mp3`, `wav`, `ogg`, `flac`, `m4a`): Served via Tauri v2 `asset:` protocol (`convertFileSrc`). Media elements use `preload="metadata"` to avoid loading giant files eagerly.
- **PDF** (`pdf`): Rendered via `asset:` protocol in an embedded viewer, with a fallback metadata card + `Open in default app` button if WebView2 PDF rendering is unavailable.
- **Text / Code** (`txt`, `md`, `json`, `csv`, `xml`, `yaml`, `toml`, `js`, `ts`, `tsx`, `jsx`, `py`, `rs`, `html`, `css`, `log`, etc.): Rust reads at most the first **64 KB** using UTF-8 lossy decoding to prevent UI stalls on huge logs, showing a truncation banner when capped.
- **Archives** (`.zip` in v1): Rust reads only the central directory entries (no disk extraction), returning up to **200 entries** (relative path + uncompressed size) for a fast contents preview. Non-zip archives (`.rar`, `.7z`, `.tar.gz`, `.gz`) display an archive metadata card.
- **Everything else** (installers, 3D models, PSD/Figma/Blend, binaries): Clean metadata card with type icon, extension badge, size, timestamps, and quick open/reveal actions.

---

## 6. File Safety, Scanning & Undo Rules

- **Scan scope *(Planner's Call)*:** Top-level non-recursive by default, with an explicit **Include subfolders** toggle (default `false`) so extracted project/asset folders aren't accidentally pulled apart. Skips OS hidden/system junk (`desktop.ini`, `Thumbs.db`, `.DS_Store`) by default.
- **Collision-safe Move:** Never overwrite an existing file. If a file with the same name exists at the destination, automatically append ` (1)`, ` (2)`, etc. before the extension (`name (1).ext`). When **Include subfolders** is ON, moved files flatten into the destination folder (collision-suffixed if needed) rather than recreating relative subfolder trees in v1 *(Planner's Call)*.
- **Collision-safe Rename:** On manual rename collision (case-insensitive check on Windows), display an inline validation error and refuse to overwrite.
- **Cross-drive Move Fallback:** Because `std::fs::rename` fails across drives on Windows (e.g., `C:` -> `D:`), fall back to copying to the destination, verifying the copied byte length matches the source, and deleting the source only after verification succeeds.
- **Trash & Undo *(Planner's Call)*:**
  - `Move` and `Rename` operations are pushed onto a **global session Undo stack** (`Ctrl+Z`). Each user action is one undo entry: a bulk move of N files creates a **single batch Undo entry** containing all N operations so one `Ctrl+Z` reverses the entire bulk action. Each record stores full source/destination paths and its scan root so `Ctrl+Z` remains safe after switching folders (refreshing the active view only if affected). Undoing always uses collision protection so it never overwrites a newer file at the old path.
  - **Session Scoping *(Planner's Call)*:** `Keep` marks are scoped per folder path in memory for the session; `Remaining` reflects the active folder; `Reclaimed space` accumulates globally across the session.
  - `Trash` sends files directly to the **Windows Recycle Bin** via the Rust `trash` crate (never permanently deleted, safe even if the app crashes). Because the `trash` crate does not support programmatic restore on Windows, the session log records trashed items and surfaces an **Open Recycle Bin** shortcut rather than silently faking a hidden app-managed trash folder.
- **3-Stage Duplicate Detection *(Planner's Call)*:**
  1. Group files by exact byte size (skip 0-byte files and unique sizes).
  2. Compute a parallel partial SHA-256 hash (first 64 KB + last 64 KB) via `rayon` for same-size groups.
  3. Compute a full SHA-256 hash only for partial-hash matches.
  - Emit scan and hashing progress events to the frontend and support cancellation when the user switches folders or rescans.

---

## 7. Architecture & Persistence

### Project Structure
```text
file-triage/
├── src-tauri/
│   ├── src/
│   │   ├── main.rs / lib.rs     # Tauri app setup, asset protocol scope, command registration
│   │   ├── scanner.rs           # Folder traversal, OS junk filtering, bucket classification
│   │   ├── duplicates.rs        # 3-stage parallel SHA-256 duplicate finder + cancellation
│   │   ├── preview.rs           # 64 KB text peek + ZIP central directory listing
│   │   ├── file_ops.rs          # Collision-safe move/rename, cross-drive fallback, trash, undo, shell open/reveal
│   │   └── config.rs            # JSON config persistence in Tauri app-data dir
│   └── Cargo.toml
├── src/
│   ├── components/              # TopBar, QuickSweep, DuplicateGroups, RapidTriage, PreviewCanvas, InspectorRail, Settings
│   ├── store/                   # Frontend state (active folder, scan results, filters, triage queue, Keep set, Undo stack)
│   ├── types/                   # Shared TS interfaces matching Rust IPC payloads
│   └── App.tsx
└── package.json
```

### Persistence (`config.rs`)
Stored as JSON in the Tauri app-data directory:
- `pinnedDestinations`: list of `{ id, label, path }` (slots `1`–`9`)
- `recentFolders`: recently scanned folder paths
- `largeFileThresholdBytes`: default `104857600` (100 MB)
- `includeSubfolders`: boolean (default `false`)
- `skipSystemJunk`: boolean (default `true`)

### Future v2 Extension Hook
Keep a clean boundary (trait/service interface) between item inspection/suggestions and UI/file operations so optional local or cloud AI folder/rename suggestions can be added in v2 without refactoring scanning, previews, or safe file ops.

---

## 8. What's Left to the Builder

- Exact crate and npm package versions compatible with Tauri v2 (`walkdir`, `rayon`, `sha2`, `trash`, `zip`, `serde`, `serde_json`, `tokio`/async commands if desired, `tauri-plugin-dialog`, `tauri-plugin-opener`, `@tanstack/react-virtual`, `lucide-react`, Tailwind CSS).
- Exact visual design tokens (dark/light theme, spacing, typography, animation timing).
- Component decomposition and exact IPC command naming/DTO shapes.
- Unit and integration test layout for Rust (`file_ops`, `duplicates`, `scanner`, `preview`) and frontend state/UI.
