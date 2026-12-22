pub mod config;
pub mod duplicates;
pub mod file_ops;
pub mod preview;
pub mod scanner;
pub mod suggestions;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

const PROGRESS_THROTTLE_STEP: u64 = 100;

#[derive(Default)]
struct ScanState {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanProgress {
    stage: String,
    current: u64,
    total: u64,
}

struct ProgressThrottler {
    app: AppHandle,
    last: Mutex<(String, u64)>,
}

impl ProgressThrottler {
    fn new(app: AppHandle) -> Self {
        Self {
            app,
            last: Mutex::new((String::new(), 0)),
        }
    }

    fn emit(&self, stage: &str, current: u64, total: u64) {
        let should_emit = {
            let mut guard = self.last.lock().unwrap_or_else(|e| e.into_inner());
            let stage_changed = guard.0 != stage;
            let is_boundary = current == 0 || (total > 0 && current >= total);
            let reached_step = current.saturating_sub(guard.1) >= PROGRESS_THROTTLE_STEP;
            if stage_changed || is_boundary || reached_step {
                guard.0.clear();
                guard.0.push_str(stage);
                guard.1 = current;
                true
            } else {
                false
            }
        };

        if should_emit {
            let _ = self.app.emit(
                "scan:progress",
                ScanProgress {
                    stage: stage.to_string(),
                    current,
                    total,
                },
            );
        }
    }
}

fn config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    Ok(dir.join("config.json"))
}

#[tauri::command]
fn get_config(app: AppHandle) -> Result<config::AppConfig, String> {
    let path = config_file_path(&app)?;
    Ok(config::load_config(&path))
}

#[tauri::command]
fn update_config(app: AppHandle, config: config::AppConfig) -> Result<(), String> {
    let path = config_file_path(&app)?;
    config::save_config(&path, &config)
}

#[tauri::command]
fn get_default_folders() -> config::DefaultFolders {
    config::get_default_folders()
}

#[tauri::command]
fn cancel_scan(state: State<'_, ScanState>) {
    let guard = state.active_cancel.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(flag) = guard.as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
async fn start_scan(
    app: AppHandle,
    state: State<'_, ScanState>,
    folder_path: String,
    options: scanner::ScanOptions,
) -> Result<scanner::ScanResult, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.active_cancel.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = guard.replace(Arc::clone(&cancel)) {
            prev.store(true, Ordering::Relaxed);
        }
    }

    let throttler = ProgressThrottler::new(app);
    let cancel_for_task = Arc::clone(&cancel);
    let root_path = folder_path.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        throttler.emit("scanning", 0, 0);
        let (files, skipped_errors) = scanner::scan_folder(
            std::path::Path::new(&root_path),
            &options,
            &cancel_for_task,
            |count| {
                throttler.emit("scanning", count, 0);
            },
        )?;

        let (bucket_summaries, large_count, large_bytes, stale_count, stale_bytes) =
            scanner::summarize_scan(&files);
        let empty_folders = scanner::find_empty_folders(
            std::path::Path::new(&root_path),
            options.skip_system_junk,
            &cancel_for_task,
        )?;
        let duplicate_list =
            duplicates::find_duplicates(&files, &cancel_for_task, |stage, current, total| {
                throttler.emit(stage, current, total);
            })?;
        let duplicate_reclaimable_bytes = duplicate_list
            .iter()
            .map(|group| group.reclaimable_bytes)
            .sum();

        Ok(scanner::ScanResult {
            root_path,
            files,
            bucket_summaries,
            large_count,
            large_bytes,
            stale_count,
            stale_bytes,
            empty_folders,
            duplicates: duplicate_list,
            duplicate_reclaimable_bytes,
            skipped_errors,
        })
    })
    .await
    .map_err(|e| format!("Scan task failed: {e}"))?;

    {
        let mut guard = state.active_cancel.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(existing) = guard.as_ref() {
            if Arc::ptr_eq(existing, &cancel) {
                *guard = None;
            }
        }
    }

    result
}

#[tauri::command]
async fn get_text_preview(path: String) -> Result<preview::TextPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview::read_text_preview(std::path::Path::new(&path))
    })
    .await
    .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
async fn get_zip_preview(path: String) -> Result<preview::ZipPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview::read_zip_preview(std::path::Path::new(&path))
    })
    .await
    .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
async fn get_document_preview(path: String) -> Result<preview::DocumentPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview::read_document_preview(std::path::Path::new(&path))
    })
    .await
    .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
async fn get_embedded_image_preview(path: String) -> Result<preview::EmbeddedImagePreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview::read_embedded_image_preview(std::path::Path::new(&path))
    })
    .await
    .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
async fn move_files(
    state: State<'_, Mutex<file_ops::UndoStack>>,
    sources: Vec<String>,
    dest_dir: String,
    root_folder: String,
) -> Result<file_ops::FileOpResult, String> {
    let (succeeded, skipped_same_folder, failed) = tauri::async_runtime::spawn_blocking(move || {
        file_ops::move_files_batch(&sources, std::path::Path::new(&dest_dir), &root_folder)
    })
    .await
    .map_err(|e| format!("Move task failed: {e}"))?;

    let undo_status = {
        let mut undo = state.lock().unwrap_or_else(|e| e.into_inner());
        if !succeeded.is_empty() {
            undo.push(file_ops::UndoEntry {
                kind: file_ops::UndoKind::Move,
                items: succeeded.clone(),
            });
        }
        undo.status()
    };

    Ok(file_ops::FileOpResult {
        succeeded,
        skipped_same_folder,
        failed,
        undo_status,
    })
}

#[tauri::command]
async fn rename_file(
    state: State<'_, Mutex<file_ops::UndoStack>>,
    src: String,
    new_name: String,
    root_folder: String,
) -> Result<(file_ops::UndoItem, file_ops::UndoStatus), String> {
    let item = tauri::async_runtime::spawn_blocking(move || {
        file_ops::rename_file_item(std::path::Path::new(&src), &new_name, &root_folder)
    })
    .await
    .map_err(|e| format!("Rename task failed: {e}"))??;

    let undo_status = {
        let mut undo = state.lock().unwrap_or_else(|e| e.into_inner());
        undo.push(file_ops::UndoEntry {
            kind: file_ops::UndoKind::Rename,
            items: vec![item.clone()],
        });
        undo.status()
    };

    Ok((item, undo_status))
}

#[tauri::command]
async fn trash_files(sources: Vec<String>, empty_folder_skip_junk: Option<bool>) -> Result<file_ops::TrashResult, String> {
    tauri::async_runtime::spawn_blocking(move || file_ops::trash_checked(&sources, empty_folder_skip_junk))
        .await
        .map_err(|e| format!("Trash task failed: {e}"))
}

#[tauri::command]
async fn undo_last(
    state: State<'_, Mutex<file_ops::UndoStack>>,
) -> Result<file_ops::UndoOutcome, String> {
    let entry = {
        let mut undo = state.lock().unwrap_or_else(|e| e.into_inner());
        undo.pop().ok_or_else(|| "Nothing to undo.".to_string())?
    };
    let kind = entry.kind;

    let (restored, failed) =
        tauri::async_runtime::spawn_blocking(move || file_ops::restore_undo_entry(entry))
            .await
            .map_err(|e| format!("Undo task failed: {e}"))?;

    let undo_status = {
        let undo = state.lock().unwrap_or_else(|e| e.into_inner());
        undo.status()
    };

    Ok(file_ops::UndoOutcome {
        kind,
        restored,
        failed,
        undo_status,
    })
}

#[tauri::command]
fn get_undo_status(state: State<'_, Mutex<file_ops::UndoStack>>) -> file_ops::UndoStatus {
    let undo = state.lock().unwrap_or_else(|e| e.into_inner());
    undo.status()
}

#[tauri::command]
fn open_file(app: AppHandle, path: String) -> Result<(), String> {
    if !std::path::Path::new(&path).exists() {
        return Err("File not found.".to_string());
    }
    app.opener()
        .open_path(&path, None::<&str>)
        .map_err(|e| format!("Failed to open file: {e}"))
}

#[tauri::command]
fn reveal_in_explorer(app: AppHandle, path: String) -> Result<(), String> {
    let target = std::path::Path::new(&path);
    if !target.exists() {
        return Err("File not found.".to_string());
    }
    app.opener()
        .reveal_item_in_dir(target)
        .map_err(|e| format!("Failed to reveal file in Explorer: {e}"))
}

#[tauri::command]
fn open_recycle_bin() -> Result<(), String> {
    file_ops::open_recycle_bin()
}

#[tauri::command]
async fn test_folder_access(folder_path: String) -> file_ops::AccessCheckResult {
    tauri::async_runtime::spawn_blocking(move || {
        file_ops::test_folder_access(std::path::Path::new(&folder_path))
    })
    .await
    .unwrap_or_else(|e| file_ops::AccessCheckResult {
        ok: false,
        exe_path: String::new(),
        blocked_by_security: false,
        message: format!("Access check task failed: {e}"),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ScanState::default())
        .manage(Mutex::new(file_ops::UndoStack::default()))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_config,
            update_config,
            get_default_folders,
            start_scan,
            cancel_scan,
            get_text_preview,
            get_zip_preview,
            get_document_preview,
            get_embedded_image_preview,
            move_files,
            rename_file,
            trash_files,
            undo_last,
            get_undo_status,
            open_file,
            reveal_in_explorer,
            open_recycle_bin,
            test_folder_access
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
