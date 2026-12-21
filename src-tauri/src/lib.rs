pub mod config;
pub mod scanner;

use std::path::PathBuf;
use tauri::Manager;

fn config_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    Ok(dir.join("config.json"))
}

#[tauri::command]
fn get_config(app: tauri::AppHandle) -> Result<config::AppConfig, String> {
    let path = config_file_path(&app)?;
    Ok(config::load_config(&path))
}

#[tauri::command]
fn update_config(app: tauri::AppHandle, config: config::AppConfig) -> Result<(), String> {
    let path = config_file_path(&app)?;
    config::save_config(&path, &config)
}

#[tauri::command]
fn get_default_folders() -> config::DefaultFolders {
    config::get_default_folders()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_config,
            update_config,
            get_default_folders
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
