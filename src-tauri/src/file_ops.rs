use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UndoKind {
    Move,
    Rename,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoItem {
    pub original_path: String,
    pub current_path: String,
    pub root_folder: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoEntry {
    pub kind: UndoKind,
    pub items: Vec<UndoItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoStatus {
    pub count: usize,
    pub latest_label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoOutcome {
    pub kind: UndoKind,
    pub restored: Vec<UndoItem>,
    pub failed: Vec<FileOpError>,
    pub undo_status: UndoStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOpError {
    pub path: String,
    pub message: String,
    pub not_found: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOpResult {
    pub succeeded: Vec<UndoItem>,
    pub skipped_same_folder: Vec<String>,
    pub failed: Vec<FileOpError>,
    pub undo_status: UndoStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashResult {
    pub trashed: Vec<String>,
    pub reclaimed_bytes: u64,
    pub failed: Vec<FileOpError>,
}

#[derive(Debug, Default)]
pub struct UndoStack {
    entries: Vec<UndoEntry>,
}

const MAX_UNDO_ENTRIES: usize = 50;

impl UndoStack {
    pub fn push(&mut self, entry: UndoEntry) {
        if self.entries.len() >= MAX_UNDO_ENTRIES {
            self.entries.remove(0);
        }
        self.entries.push(entry);
    }

    pub fn pop(&mut self) -> Option<UndoEntry> {
        self.entries.pop()
    }

    pub fn status(&self) -> UndoStatus {
        let count = self.entries.len();
        let latest_label = self.entries.last().map(|entry| {
            let n = entry.items.len();
            match entry.kind {
                UndoKind::Move => {
                    if n == 1 {
                        "Undo move (1 file)".to_string()
                    } else {
                        format!("Undo move ({n} files)")
                    }
                }
                UndoKind::Rename => {
                    if n == 1 {
                        "Undo rename".to_string()
                    } else {
                        format!("Undo rename ({n} files)")
                    }
                }
            }
        });
        UndoStatus {
            count,
            latest_label,
        }
    }
}

fn normalized_path_key(path: &Path) -> String {
    let raw = fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .into_owned();
    let trimmed = raw.trim_end_matches(['\\', '/']);
    #[cfg(windows)]
    {
        trimmed.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        trimmed.to_string()
    }
}

fn same_dir(a: &Path, b: &Path) -> bool {
    normalized_path_key(a) == normalized_path_key(b)
}

/// If `target` already exists, appends ` (1)`, ` (2)`, ... before the extension.
pub fn resolve_collision_path(target: &Path) -> PathBuf {
    if fs::symlink_metadata(target).is_err() {
        return target.to_path_buf();
    }

    let parent = target.parent();
    let stem = target
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = target
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .filter(|e| !e.is_empty());

    for i in 1usize.. {
        let file_name = match &ext {
            Some(ext) => format!("{stem} ({i}).{ext}"),
            None => format!("{stem} ({i})"),
        };
        let candidate = match parent {
            Some(p) if !p.as_os_str().is_empty() => p.join(&file_name),
            _ => PathBuf::from(&file_name),
        };
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
    }

    unreachable!("collision resolution loop exhausted usize")
}

fn friendly_io_error(action: &str, err: &io::Error, path: &Path) -> String {
    if err.kind() == ErrorKind::PermissionDenied {
        let is_readonly = fs::symlink_metadata(path)
            .map(|m| m.permissions().readonly())
            .unwrap_or(false);
        if is_readonly {
            return "This file is read-only and could not be changed".to_string();
        }
        return "Blocked by Windows Security or your antivirus".to_string();
    }
    format!("Failed to {action}: {err}")
}

fn is_cross_device_error(err: &io::Error) -> bool {
    #[cfg(windows)]
    {
        err.raw_os_error() == Some(17) // ERROR_NOT_SAME_DEVICE
    }
    #[cfg(not(windows))]
    {
        err.raw_os_error() == Some(18) // EXDEV
    }
}

// A preflight collision check cannot prevent a concurrent writer from creating dst.
#[cfg(windows)]
fn rename_exclusive(src: &Path, dst: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

    fn wide(path: &Path) -> io::Result<Vec<u16>> {
        let mut units: Vec<_> = path.as_os_str().encode_wide().collect();
        if units.contains(&0) {
            return Err(io::Error::from(ErrorKind::InvalidInput));
        }
        units.push(0);
        Ok(units)
    }
    let src = wide(src)?;
    let dst = wide(dst)?;
    // Both buffers are NUL-terminated and live through the call. No REPLACE_EXISTING.
    if unsafe { MoveFileExW(src.as_ptr(), dst.as_ptr(), 0) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn rename_exclusive(src: &Path, dst: &Path) -> io::Result<()> {
    if dst.try_exists()? {
        return Err(io::Error::from(ErrorKind::AlreadyExists));
    }
    fs::rename(src, dst)
}

/// Moves `src` to `dst`. When `force_copy_fallback` is true or `fs::rename` fails with a
/// cross-device error (e.g. cross-drive move), creates `dst` exclusively, stream-copies
/// `src` -> `dst`, verifies exact byte length, and removes `src` only after verification
/// succeeds. If copy, verify, or source removal fails, the newly created `dst` is removed.
pub fn move_file_with_fallback(
    src: &Path,
    dst: &Path,
    force_copy_fallback: bool,
) -> Result<(), String> {
    if !force_copy_fallback {
        match rename_exclusive(src, dst) {
            Ok(()) => return Ok(()),
            Err(err) if is_cross_device_error(&err) => {}
            Err(err) => return Err(friendly_io_error("move file", &err, src)),
        }
    }

    let mut src_file = fs::File::open(src).map_err(|e| friendly_io_error("open source file", &e, src))?;
    let src_meta = src_file
        .metadata()
        .map_err(|e| friendly_io_error("read source metadata", &e, src))?;
    let src_len = src_meta.len();
    let src_modified = src_meta.modified().ok();

    let mut dst_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dst)
        .map_err(|e| friendly_io_error("create destination file", &e, dst))?;

    let copy_res = io::copy(&mut src_file, &mut dst_file);
    let copied_bytes = match copy_res {
        Ok(n) => n,
        Err(e) => {
            drop(dst_file);
            drop(src_file);
            let _ = fs::remove_file(dst);
            return Err(friendly_io_error("copy file", &e, src));
        }
    };

    if let Err(e) = dst_file.sync_data() {
        drop(dst_file);
        drop(src_file);
        let _ = fs::remove_file(dst);
        return Err(friendly_io_error("flush copied file", &e, dst));
    }

    if let Some(mtime) = src_modified {
        let _ = dst_file.set_modified(mtime);
    }

    drop(dst_file);
    drop(src_file);

    let dst_len = match fs::metadata(dst) {
        Ok(meta) => meta.len(),
        Err(e) => {
            let _ = fs::remove_file(dst);
            return Err(friendly_io_error("verify copied file", &e, dst));
        }
    };

    if copied_bytes != src_len || dst_len != src_len {
        let _ = fs::remove_file(dst);
        return Err(format!(
            "Copy verification failed: expected {src_len} bytes, got {dst_len} bytes"
        ));
    }

    if let Err(e) = fs::remove_file(src) {
        let _ = fs::remove_file(dst);
        return Err(friendly_io_error("remove source after copy", &e, src));
    }
    Ok(())
}

/// Moves `sources` into `dest_dir` (flattening nested sources) with collision auto-suffixing.
/// Moving a file to its own parent folder is treated as a no-op and recorded in `skipped_same_folder`.
pub fn move_files_batch(
    sources: &[String],
    dest_dir: &Path,
    root_folder: &str,
) -> (Vec<UndoItem>, Vec<String>, Vec<FileOpError>) {
    let mut succeeded = Vec::new();
    let mut skipped_same_folder = Vec::new();
    let mut failed = Vec::new();

    for src_str in sources {
        let src = Path::new(src_str);
        match fs::symlink_metadata(src) {
            Ok(meta) => {
                if meta.file_type().is_symlink() || !meta.is_file() {
                    failed.push(FileOpError {
                        path: src_str.clone(),
                        message: "Only regular files can be moved (folders and links are skipped).".to_string(),
                        not_found: false,
                    });
                    continue;
                }
            }
            Err(e) => {
                failed.push(FileOpError {
                    path: src_str.clone(),
                    message: if e.kind() == ErrorKind::NotFound {
                        "File not found".to_string()
                    } else {
                        friendly_io_error("read file", &e, src)
                    },
                    not_found: e.kind() == ErrorKind::NotFound,
                });
                continue;
            }
        }

        if !dest_dir.is_dir() {
            failed.push(FileOpError {
                path: src_str.clone(),
                message: format!("Destination is not a folder: {}", dest_dir.display()),
                not_found: false,
            });
            continue;
        }

        if let Some(parent) = src.parent() {
            if same_dir(parent, dest_dir) {
                skipped_same_folder.push(src_str.clone());
                continue;
            }
        }

        let Some(file_name) = src.file_name() else {
            failed.push(FileOpError {
                path: src_str.clone(),
                message: "Invalid source file path".to_string(),
                not_found: false,
            });
            continue;
        };

        let dst = resolve_collision_path(&dest_dir.join(file_name));
        match move_file_with_fallback(src, &dst, false) {
            Ok(()) => succeeded.push(UndoItem {
                original_path: src_str.clone(),
                current_path: dst.to_string_lossy().into_owned(),
                root_folder: root_folder.to_string(),
            }),
            Err(message) => failed.push(FileOpError {
                path: src_str.clone(),
                message,
                not_found: !src.exists(),
            }),
        }
    }

    (succeeded, skipped_same_folder, failed)
}

/// Moves `sources` into `dest_dir` and records a single batch `UndoEntry` in `undo`.
pub fn move_files(
    sources: &[String],
    dest_dir: &Path,
    root_folder: &str,
    undo: &mut UndoStack,
) -> FileOpResult {
    let (succeeded, skipped_same_folder, failed) = move_files_batch(sources, dest_dir, root_folder);

    if !succeeded.is_empty() {
        undo.push(UndoEntry {
            kind: UndoKind::Move,
            items: succeeded.clone(),
        });
    }

    FileOpResult {
        succeeded,
        skipped_same_folder,
        failed,
        undo_status: undo.status(),
    }
}

fn is_windows_reserved_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name);
    let upper = stem.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn validate_filename(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("File name cannot be empty.".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Invalid file name.".to_string());
    }
    if trimmed.ends_with('.') {
        return Err("File name cannot end with a dot.".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err("File name cannot contain path separators (/ or \\).".to_string());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err("File name contains invalid characters (< > : \" | ? *).".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("File name contains invalid control characters.".to_string());
    }
    if is_windows_reserved_name(trimmed) {
        return Err("That file name is reserved by Windows.".to_string());
    }
    Ok(trimmed.to_string())
}

/// Renames `src` in place, rejecting invalid names and case-insensitive sibling collisions.
/// Case-only renames of the same file are allowed when no other sibling collides.
pub fn rename_file_item(src: &Path, new_name: &str, root_folder: &str) -> Result<UndoItem, String> {
    let trimmed = validate_filename(new_name)?;

    match fs::symlink_metadata(src) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err("Only regular files can be renamed.".to_string());
            }
        }
        Err(e) if e.kind() == ErrorKind::NotFound => return Err("File not found.".to_string()),
        Err(e) => return Err(friendly_io_error("read file", &e, src)),
    }

    let parent = src
        .parent()
        .ok_or_else(|| "Source file has no parent folder.".to_string())?;
    let current_name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if trimmed == current_name {
        return Err("File already has that name.".to_string());
    }
    let trimmed_lower = trimmed.to_lowercase();

    let entries = fs::read_dir(parent).map_err(|e| format!("Failed to read folder: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to inspect folder entry: {e}"))?;
        let entry_name = entry.file_name().to_string_lossy().into_owned();
        if entry_name.to_lowercase() == trimmed_lower && entry_name != current_name {
            return Err(format!(
                "A file named \"{trimmed}\" already exists in this folder."
            ));
        }
    }

    let dst = parent.join(&trimmed);
    rename_exclusive(src, &dst).map_err(|e| friendly_io_error("rename file", &e, src))?;

    Ok(UndoItem {
        original_path: src.to_string_lossy().into_owned(),
        current_path: dst.to_string_lossy().into_owned(),
        root_folder: root_folder.to_string(),
    })
}

/// Renames `src` in place and pushes an `UndoKind::Rename` entry onto `undo`.
pub fn rename_file(
    src: &Path,
    new_name: &str,
    root_folder: &str,
    undo: &mut UndoStack,
) -> Result<(UndoItem, UndoStatus), String> {
    let item = rename_file_item(src, new_name, root_folder)?;
    undo.push(UndoEntry {
        kind: UndoKind::Rename,
        items: vec![item.clone()],
    });

    Ok((item, undo.status()))
}

/// Sends each file in `sources` to the OS Recycle Bin via the `trash` crate.
/// Failures on individual files do not abort the rest of the batch.
pub fn trash_files(sources: &[String]) -> TrashResult {
    trash_checked(sources, None)
}

// None means ordinary files only. Folder cleanup must explicitly supply the scan policy.
pub fn trash_checked(sources: &[String], empty_folder_skip_junk: Option<bool>) -> TrashResult {
    let mut trashed = Vec::new();
    let mut reclaimed_bytes: u64 = 0;
    let mut failed = Vec::new();

    let mut candidates: Vec<(String, u64)> = Vec::new();

    for src_str in sources {
        let path = Path::new(src_str);
        let size = match fs::symlink_metadata(path) {
            Ok(meta) => {
                let valid = match empty_folder_skip_junk {
                    Some(skip) => meta.is_dir() && crate::scanner::still_empty(path, skip),
                    None => meta.is_file(),
                };
                if !valid {
                    failed.push(FileOpError {
                        path: src_str.clone(),
                        message: "Item changed or folder is no longer empty. Rescan before retrying.".into(),
                        not_found: false,
                    });
                    continue;
                }
                if meta.is_dir() { 0 } else { meta.len() }
            }
            Err(e) => {
                failed.push(FileOpError {
                    path: src_str.clone(),
                    message: e.to_string(),
                    not_found: e.kind() == ErrorKind::NotFound,
                });
                continue;
            }
        };
        candidates.push((src_str.clone(), size));
    }

    if !candidates.is_empty() {
        // Run all Recycle Bin deletions on a single fresh STA thread for the batch.
        let batch_outcomes = std::thread::spawn(move || {
            candidates
                .into_iter()
                .map(|(src_str, size)| {
                    let res = recycle_single_item(Path::new(&src_str));
                    (src_str, size, res)
                })
                .collect::<Vec<_>>()
        })
        .join();

        match batch_outcomes {
            Ok(items) => {
                for (src_str, size, res) in items {
                    match res {
                        Ok(()) => {
                            trashed.push(src_str);
                            reclaimed_bytes = reclaimed_bytes.saturating_add(size);
                        }
                        Err(err_msg) => {
                            let not_found = !Path::new(&src_str).exists();
                            failed.push(FileOpError {
                                path: src_str,
                                message: err_msg,
                                not_found,
                            });
                        }
                    }
                }
            }
            Err(_) => {
                failed.push(FileOpError {
                    path: String::new(),
                    message: "Recycle Bin worker thread panicked.".to_string(),
                    not_found: false,
                });
            }
        }
    }

    TrashResult {
        trashed,
        reclaimed_bytes,
        failed,
    }
}

fn recycle_single_item(path: &Path) -> Result<(), String> {
    match trash::delete(path) {
        Ok(()) => Ok(()),
        Err(e) => {
            let err_str = e.to_string();
            #[cfg(target_os = "windows")]
            if err_str.contains("0x80270021")
                || err_str
                    .to_ascii_lowercase()
                    .contains("access denied to the source")
            {
                match sh_recycle_file(path) {
                    Ok(()) => return Ok(()),
                    Err(fallback_err) => {
                        if !path.is_dir() {
                            if let Err(open_err) = fs::OpenOptions::new().write(true).open(path) {
                                if open_err.kind() == ErrorKind::PermissionDenied {
                                    return Err(friendly_io_error("recycle file", &open_err, path));
                                }
                            }
                        }
                        let _ = (fallback_err, err_str);
                        return Err(
                            "Could not move to Recycle Bin — the file may be open in another app or protected by your antivirus"
                                .to_string(),
                        );
                    }
                }
            }
            Err(err_str)
        }
    }
}

#[cfg(target_os = "windows")]
fn sh_recycle_file(path: &Path) -> Result<(), String> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    #[repr(C)]
    struct ShFileOpStructW {
        hwnd: *mut c_void,
        w_func: u32,
        p_from: *const u16,
        p_to: *const u16,
        f_flags: u16,
        f_any_operations_aborted: i32,
        h_name_mappings: *mut c_void,
        lpsz_progress_title: *const u16,
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(lp_file_op: *mut ShFileOpStructW) -> i32;
    }

    const FO_DELETE: u32 = 0x0003;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;
    const FOF_WANTNUKEWARNING: u16 = 0x4000;

    if !path.is_absolute() {
        return Err("Refusing to recycle a relative path.".to_string());
    }

    let display = path.to_string_lossy();
    let clean = display.strip_prefix(r"\\?\").unwrap_or(&display);
    if clean.starts_with(r"\\") {
        return Err("Recycle Bin is not supported for network paths.".to_string());
    }
    if clean.len() >= 259 {
        return Err("Path is too long for safe Recycle Bin fallback.".to_string());
    }

    let mut wide: Vec<u16> = std::ffi::OsStr::new(clean).encode_wide().collect();
    wide.push(0);
    wide.push(0); // double-NUL terminated list required by SHFileOperationW

    let mut op = ShFileOpStructW {
        hwnd: ptr::null_mut(),
        w_func: FO_DELETE,
        p_from: wide.as_ptr(),
        p_to: ptr::null(),
        f_flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI | FOF_WANTNUKEWARNING,
        f_any_operations_aborted: 0,
        h_name_mappings: ptr::null_mut(),
        lpsz_progress_title: ptr::null(),
    };

    let code = unsafe { SHFileOperationW(&mut op) };
    if code == 0 && op.f_any_operations_aborted == 0 {
        Ok(())
    } else if op.f_any_operations_aborted != 0 {
        Err("Operation was aborted by Windows.".to_string())
    } else {
        Err(format!("Windows shell error code {code:#x}"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessCheckResult {
    pub ok: bool,
    pub exe_path: String,
    pub blocked_by_security: bool,
    pub message: String,
}

fn current_exe_display() -> String {
    match std::env::current_exe() {
        Ok(p) => {
            let s = p.to_string_lossy().into_owned();
            s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
        }
        Err(_) => String::new(),
    }
}

/// Probes whether Sift can create a tiny temporary file inside `folder` and move it to the OS Recycle Bin.
pub fn test_folder_access(folder: &Path) -> AccessCheckResult {
    let exe_path = current_exe_display();

    if !folder.exists() || !folder.is_dir() {
        return AccessCheckResult {
            ok: false,
            exe_path,
            blocked_by_security: false,
            message: format!("Folder does not exist: {}", folder.display()),
        };
    }

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let probe_name = format!(".sift-access-check-{}-{ts}.png", std::process::id());
    let probe_path = folder.join(probe_name);

    if let Err(err) = fs::write(&probe_path, b"sift") {
        let lower = err.to_string().to_ascii_lowercase();
        let blocked = err.kind() == ErrorKind::PermissionDenied
            || lower.contains("access is denied")
            || lower.contains("permission denied");
        return AccessCheckResult {
            ok: false,
            exe_path,
            blocked_by_security: blocked,
            message: if blocked {
                "Windows Security or your antivirus blocked Sift from modifying this folder."
                    .to_string()
            } else {
                "Could not test this folder. Make sure it exists and is not read-only.".to_string()
            },
        };
    }

    let probe_str = probe_path.to_string_lossy().into_owned();
    let trash_res = trash_files(&[probe_str]);

    if trash_res.failed.is_empty() {
        return AccessCheckResult {
            ok: true,
            exe_path,
            blocked_by_security: false,
            message: "Read, write, and Recycle Bin access verified.".to_string(),
        };
    }

    // Best-effort cleanup of our own tiny probe file so we don't leave clutter behind.
    let _ = fs::remove_file(&probe_path);

    let msg = trash_res.failed[0].message.clone();
    let lower = msg.to_ascii_lowercase();
    let blocked = lower.contains("access denied")
        || lower.contains("blocked by")
        || lower.contains("antivirus")
        || lower.contains("0x80270021")
        || lower.contains("0x78")
        || lower.contains("permission");

    AccessCheckResult {
        ok: false,
        exe_path,
        blocked_by_security: blocked,
        message: if blocked {
            "Windows Security or your antivirus blocked Sift from recycling files in this folder."
                .to_string()
        } else {
            msg
        },
    }
}

/// Restores all items in `entry` without overwriting newly created files at original paths.
pub fn restore_undo_entry(entry: UndoEntry) -> (Vec<UndoItem>, Vec<FileOpError>) {
    let mut restored = Vec::new();
    let mut failed = Vec::new();

    for item in entry.items {
        let current = Path::new(&item.current_path);
        let original = Path::new(&item.original_path);

        if !current.exists() {
            failed.push(FileOpError {
                path: item.current_path.clone(),
                message: "File not found".to_string(),
                not_found: true,
            });
            continue;
        }

        let is_case_only_rename = entry.kind == UndoKind::Rename
            && match (current.parent(), original.parent()) {
                (Some(cp), Some(op)) => same_dir(cp, op),
                _ => false,
            }
            && current
                .file_name()
                .zip(original.file_name())
                .map(|(c, o)| c.to_string_lossy().to_lowercase() == o.to_string_lossy().to_lowercase())
                .unwrap_or(false);

        let target = if is_case_only_rename {
            original.to_path_buf()
        } else {
            if let Some(parent) = original.parent() {
                if !parent.as_os_str().is_empty() && !parent.exists() {
                    if let Err(e) = fs::create_dir_all(parent) {
                        failed.push(FileOpError {
                            path: item.current_path.clone(),
                            message: format!("Failed to recreate original folder: {e}"),
                            not_found: false,
                        });
                        continue;
                    }
                }
            }
            resolve_collision_path(original)
        };

        let result = if is_case_only_rename {
            rename_exclusive(current, &target).map_err(|e| format!("Failed to undo rename: {e}"))
        } else {
            move_file_with_fallback(current, &target, false)
        };

        match result {
            Ok(()) => restored.push(UndoItem {
                original_path: item.current_path,
                current_path: target.to_string_lossy().into_owned(),
                root_folder: item.root_folder,
            }),
            Err(message) => {
                let not_found = !current.exists();
                failed.push(FileOpError {
                    path: item.current_path,
                    message,
                    not_found,
                });
            }
        }
    }

    (restored, failed)
}

/// Pops the most recent batch `UndoEntry` and restores its items without overwriting
/// any newly created files at the original paths.
pub fn undo_last(undo: &mut UndoStack) -> Result<UndoOutcome, String> {
    let entry = undo.pop().ok_or_else(|| "Nothing to undo.".to_string())?;
    let kind = entry.kind;
    let (restored, failed) = restore_undo_entry(entry);

    Ok(UndoOutcome {
        kind,
        restored,
        failed,
        undo_status: undo.status(),
    })
}

/// Opens the OS Recycle Bin.
pub fn open_recycle_bin() -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg("shell:RecycleBinFolder")
            .spawn()
            .map_err(|e| format!("Failed to open Recycle Bin: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Opening the Recycle Bin is only supported on Windows.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn refuses_late_collision() {
        let dir = TempDir::new().unwrap();
        let src = dir.path().join("source");
        let dst = resolve_collision_path(&dir.path().join("target"));
        fs::write(&src, b"original").unwrap();
        fs::write(&dst, b"new").unwrap();
        assert!(move_file_with_fallback(&src, &dst, false).is_err());
        assert_eq!(fs::read(src).unwrap(), b"original");
        assert_eq!(fs::read(dst).unwrap(), b"new");
    }

    #[test]
    fn refuses_changed_folder_and_wrong_item_types() {
        let dir = TempDir::new().unwrap();
        let folder = vec![dir.path().display().to_string()];
        assert_eq!(trash_files(&folder).failed.len(), 1);
        let child = dir.path().join("notes.txt");
        fs::write(&child, b"new").unwrap();
        assert_eq!(trash_checked(&folder, Some(true)).failed.len(), 1);
        assert_eq!(trash_checked(&[child.display().to_string()], Some(false)).failed.len(), 1);
        assert!(child.exists());
    }

    #[test]
    fn resolve_collision_appends_incrementing_suffix() {
        let dir = TempDir::new().expect("temp dir");
        let a_png = dir.path().join("a.png");
        assert_eq!(resolve_collision_path(&a_png), a_png);

        fs::write(&a_png, b"1").expect("write a.png");
        assert_eq!(resolve_collision_path(&a_png), dir.path().join("a (1).png"));

        fs::write(dir.path().join("a (1).png"), b"2").expect("write a (1).png");
        assert_eq!(resolve_collision_path(&a_png), dir.path().join("a (2).png"));

        let readme = dir.path().join("README");
        fs::write(&readme, b"hello").expect("write README");
        assert_eq!(
            resolve_collision_path(&readme),
            dir.path().join("README (1)")
        );
    }

    #[test]
    fn move_to_same_folder_is_noop() {
        let dir = TempDir::new().expect("temp dir");
        let file = dir.path().join("a.png");
        fs::write(&file, b"img").expect("write file");

        let mut undo = UndoStack::default();
        let src_str = file.to_string_lossy().into_owned();
        let root_str = dir.path().to_string_lossy().into_owned();
        let result = move_files(std::slice::from_ref(&src_str), dir.path(), &root_str, &mut undo);

        assert!(result.succeeded.is_empty());
        assert!(result.failed.is_empty());
        assert_eq!(result.skipped_same_folder, vec![src_str]);
        assert!(!dir.path().join("a (1).png").exists());
        assert!(file.exists());
        assert_eq!(undo.status().count, 0);
        assert_eq!(result.undo_status.count, 0);
    }

    #[test]
    fn bulk_move_creates_single_batch_undo_entry() {
        let src_dir = TempDir::new().expect("src dir");
        let dst_dir = TempDir::new().expect("dst dir");
        let mut sources = Vec::new();

        for i in 1..=3 {
            let p = src_dir.path().join(format!("file{i}.txt"));
            fs::write(&p, format!("content {i}")).expect("write file");
            sources.push(p.to_string_lossy().into_owned());
        }

        let mut undo = UndoStack::default();
        let root = src_dir.path().to_string_lossy().into_owned();
        let res = move_files(&sources, dst_dir.path(), &root, &mut undo);

        assert_eq!(res.succeeded.len(), 3);
        assert!(res.failed.is_empty());
        assert_eq!(res.undo_status.count, 1);
        assert_eq!(
            res.undo_status.latest_label.as_deref(),
            Some("Undo move (3 files)")
        );

        let outcome = undo_last(&mut undo).expect("undo last");
        assert_eq!(outcome.kind, UndoKind::Move);
        assert_eq!(outcome.restored.len(), 3);
        assert!(outcome.failed.is_empty());
        assert_eq!(outcome.undo_status.count, 0);

        for i in 1..=3 {
            assert!(src_dir.path().join(format!("file{i}.txt")).exists());
            assert!(!dst_dir.path().join(format!("file{i}.txt")).exists());
        }
    }

    #[test]
    fn undo_protects_against_collision_at_original_path() {
        let src_dir = TempDir::new().expect("src dir");
        let dst_dir = TempDir::new().expect("dst dir");
        let original = src_dir.path().join("a.txt");
        fs::write(&original, b"moved-content").expect("write original");

        let mut undo = UndoStack::default();
        let root = src_dir.path().to_string_lossy().into_owned();
        let res = move_files(
            &[original.to_string_lossy().into_owned()],
            dst_dir.path(),
            &root,
            &mut undo,
        );
        assert_eq!(res.succeeded.len(), 1);
        assert_eq!(undo.status().count, 1);

        // Create a new file at the original path before undoing.
        fs::write(&original, b"new-content").expect("write colliding file");

        let outcome = undo_last(&mut undo).expect("undo last");
        assert_eq!(outcome.restored.len(), 1);
        assert!(outcome.failed.is_empty());

        let suffix_path = src_dir.path().join("a (1).txt");
        assert_eq!(fs::read(&original).expect("read original"), b"new-content");
        assert_eq!(
            fs::read(&suffix_path).expect("read restored"),
            b"moved-content"
        );
        assert!(!dst_dir.path().join("a.txt").exists());
    }

    #[test]
    fn rename_rejects_case_insensitive_collision() {
        let dir = TempDir::new().expect("temp dir");
        let existing = dir.path().join("Photo.png");
        let other = dir.path().join("other.png");
        fs::write(&existing, b"existing").expect("write existing");
        fs::write(&other, b"other").expect("write other");

        let mut undo = UndoStack::default();
        let root = dir.path().to_string_lossy().into_owned();
        let err = rename_file(&other, "photo.png", &root, &mut undo);
        assert!(err.is_err());
        assert_eq!(undo.status().count, 0);
        assert!(other.exists());

        // Case-only rename of the same file succeeds when no other file collides.
        let single_dir = TempDir::new().expect("single dir");
        let lower = single_dir.path().join("photo.png");
        fs::write(&lower, b"self").expect("write lower");
        let single_root = single_dir.path().to_string_lossy().into_owned();
        let (item, status) =
            rename_file(&lower, "Photo.png", &single_root, &mut undo).expect("case-only rename");
        assert_eq!(status.count, 1);
        assert_eq!(status.latest_label.as_deref(), Some("Undo rename"));
        assert!(Path::new(&item.current_path).ends_with("Photo.png"));
        assert_eq!(
            fs::read(single_dir.path().join("Photo.png")).expect("read renamed"),
            b"self"
        );
    }

    #[test]
    fn copy_verify_remove_fallback_preserves_content() {
        let src_dir = TempDir::new().expect("src dir");
        let dst_dir = TempDir::new().expect("dst dir");
        let src = src_dir.path().join("payload.bin");
        let dst = dst_dir.path().join("payload.bin");
        let payload: Vec<u8> = (0..10_000).map(|i| (i % 251) as u8).collect();
        fs::write(&src, &payload).expect("write payload");

        move_file_with_fallback(&src, &dst, true).expect("fallback move");

        assert!(!src.exists());
        assert!(dst.exists());
        assert_eq!(fs::read(&dst).expect("read dst"), payload);
    }

    #[test]
    fn copy_fallback_refuses_to_overwrite_existing_destination() {
        let src_dir = TempDir::new().expect("src dir");
        let dst_dir = TempDir::new().expect("dst dir");
        let src = src_dir.path().join("payload.bin");
        let dst = dst_dir.path().join("payload.bin");
        fs::write(&src, b"new-data").expect("write src");
        fs::write(&dst, b"existing-data").expect("write dst");

        let err = move_file_with_fallback(&src, &dst, true);
        assert!(err.is_err());
        assert_eq!(fs::read(&src).expect("read src"), b"new-data");
        assert_eq!(fs::read(&dst).expect("read dst"), b"existing-data");
    }

    #[test]
    fn missing_source_reports_not_found_error() {
        let dir = TempDir::new().expect("temp dir");
        let dst_dir = TempDir::new().expect("dst dir");
        let missing = dir.path().join("does_not_exist.txt");
        let missing_str = missing.to_string_lossy().into_owned();
        let root = dir.path().to_string_lossy().into_owned();

        let mut undo = UndoStack::default();
        let move_res = move_files(std::slice::from_ref(&missing_str), dst_dir.path(), &root, &mut undo);
        assert!(move_res.succeeded.is_empty());
        assert_eq!(move_res.failed.len(), 1);
        assert!(move_res.failed[0].not_found);
        assert_eq!(move_res.failed[0].path, missing_str);
        assert_eq!(undo.status().count, 0);

        let trash_res = trash_files(std::slice::from_ref(&missing_str));
        assert!(trash_res.trashed.is_empty());
        assert_eq!(trash_res.reclaimed_bytes, 0);
        assert_eq!(trash_res.failed.len(), 1);
        assert!(trash_res.failed[0].not_found);
        assert_eq!(trash_res.failed[0].path, missing_str);
    }

    #[test]
    fn test_folder_access_reports_missing_folder_cleanly() {
        let dir = TempDir::new().expect("temp dir");
        let missing = dir.path().join("nope");
        let res = test_folder_access(&missing);
        assert!(!res.ok);
        assert!(!res.blocked_by_security);
        assert!(res.message.contains("does not exist"));
    }

    #[test]
    fn validate_filename_rejects_trailing_dot_and_reserved_names() {
        assert!(validate_filename("report.").is_err());
        assert!(validate_filename("CON").is_err());
        assert!(validate_filename("nul.txt").is_err());
        assert!(validate_filename("com1.log").is_err());
        assert!(validate_filename("valid.txt").is_ok());
    }

    #[test]
    fn move_and_rename_reject_directories() {
        let dir = TempDir::new().unwrap();
        let sub = dir.path().join("subfolder");
        let dst = dir.path().join("dest");
        fs::create_dir(&sub).unwrap();
        fs::create_dir(&dst).unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        let mut undo = UndoStack::default();

        let move_res = move_files(&[sub.to_string_lossy().into_owned()], &dst, &root, &mut undo);
        assert!(move_res.succeeded.is_empty());
        assert_eq!(move_res.failed.len(), 1);
        assert!(sub.exists());

        let rename_res = rename_file(&sub, "renamed", &root, &mut undo);
        assert!(rename_res.is_err());
        assert!(sub.exists());
    }
}
