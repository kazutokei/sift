use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const DEFAULT_LARGE_FILE_THRESHOLD_BYTES: u64 = 104_857_600;
pub const MAX_PINNED_DESTINATIONS: usize = 9;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedDestination {
    pub id: String,
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub pinned_destinations: Vec<PinnedDestination>,
    pub recent_folders: Vec<String>,
    pub large_file_threshold_bytes: u64,
    pub include_subfolders: bool,
    pub skip_system_junk: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultFolders {
    pub downloads: Option<String>,
    pub desktop: Option<String>,
    pub documents: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            pinned_destinations: Vec::new(),
            recent_folders: Vec::new(),
            large_file_threshold_bytes: DEFAULT_LARGE_FILE_THRESHOLD_BYTES,
            include_subfolders: false,
            skip_system_junk: true,
        }
    }
}

pub fn load_config(path: &Path) -> AppConfig {
    match fs::read_to_string(path) {
        Ok(contents) => serde_json::from_str(&contents).unwrap_or_default(),
        Err(_) => AppConfig::default(),
    }
}

pub fn save_config(path: &Path, config: &AppConfig) -> Result<(), String> {
    if config.pinned_destinations.len() > MAX_PINNED_DESTINATIONS {
        return Err(format!(
            "Cannot save more than {MAX_PINNED_DESTINATIONS} pinned destinations (got {})",
            config.pinned_destinations.len()
        ));
    }

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create config directory: {e}"))?;
        }
    }

    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write config file: {e}"))?;
    Ok(())
}

pub fn get_default_folders() -> DefaultFolders {
    let to_opt_string = |p: std::path::PathBuf| p.to_string_lossy().into_owned();
    DefaultFolders {
        downloads: dirs::download_dir().map(to_opt_string),
        desktop: dirs::desktop_dir().map(to_opt_string),
        documents: dirs::document_dir().map(to_opt_string),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn defaults_match_spec() {
        let cfg = AppConfig::default();
        assert_eq!(cfg.large_file_threshold_bytes, 104_857_600);
        assert!(!cfg.include_subfolders);
        assert!(cfg.skip_system_junk);
        assert!(cfg.pinned_destinations.is_empty());
        assert!(cfg.recent_folders.is_empty());
    }

    #[test]
    fn save_and_load_round_trip() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("nested").join("config.json");

        let cfg = AppConfig {
            pinned_destinations: vec![
                PinnedDestination {
                    id: "pin-1".to_string(),
                    label: "Archive".to_string(),
                    path: "C:\\Archive".to_string(),
                },
                PinnedDestination {
                    id: "pin-2".to_string(),
                    label: "Projects".to_string(),
                    path: "C:\\Projects".to_string(),
                },
            ],
            recent_folders: vec!["C:\\Users\\Test\\Downloads".to_string()],
            large_file_threshold_bytes: 50_000_000,
            include_subfolders: true,
            skip_system_junk: false,
        };

        save_config(&path, &cfg).expect("save_config should succeed");
        let loaded = load_config(&path);
        assert_eq!(loaded, cfg);
    }

    #[test]
    fn missing_or_corrupt_json_falls_back_to_defaults() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("does-not-exist.json");
        assert_eq!(load_config(&missing), AppConfig::default());

        let corrupt = dir.path().join("corrupt.json");
        fs::write(&corrupt, "{invalid json").unwrap();
        assert_eq!(load_config(&corrupt), AppConfig::default());
    }

    #[test]
    fn save_config_rejects_more_than_nine_pinned_destinations() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("config.json");

        let pins = (1..=10)
            .map(|i| PinnedDestination {
                id: format!("pin-{i}"),
                label: format!("Dest {i}"),
                path: format!("C:\\Dest{i}"),
            })
            .collect();

        let cfg = AppConfig {
            pinned_destinations: pins,
            ..AppConfig::default()
        };

        let result = save_config(&path, &cfg);
        assert!(result.is_err());
    }
}
