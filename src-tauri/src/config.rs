use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const DEFAULT_LARGE_FILE_THRESHOLD_BYTES: u64 = 104_857_600;
pub const DEFAULT_STALE_DAYS_THRESHOLD: u32 = 90;
pub const MAX_PINNED_DESTINATIONS: usize = 9;

fn default_large_file_threshold_bytes() -> u64 {
    DEFAULT_LARGE_FILE_THRESHOLD_BYTES
}

fn default_skip_system_junk() -> bool {
    true
}

fn default_stale_days_threshold() -> u32 {
    DEFAULT_STALE_DAYS_THRESHOLD
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum RuleAction {
    MoveTo {
        #[serde(rename = "destDir")]
        dest_dir: String,
    },
    Trash,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SortRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    #[serde(default)]
    pub match_extensions: Vec<String>,
    #[serde(default)]
    pub match_name_contains: Option<String>,
    #[serde(default)]
    pub match_category: Option<crate::scanner::FileCategory>,
    #[serde(default)]
    pub min_size_bytes: Option<u64>,
    #[serde(default)]
    pub min_age_days: Option<u32>,
    pub action: RuleAction,
}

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
    #[serde(default)]
    pub pinned_destinations: Vec<PinnedDestination>,
    #[serde(default)]
    pub recent_folders: Vec<String>,
    #[serde(default = "default_large_file_threshold_bytes")]
    pub large_file_threshold_bytes: u64,
    #[serde(default)]
    pub include_subfolders: bool,
    #[serde(default = "default_skip_system_junk")]
    pub skip_system_junk: bool,
    #[serde(default = "default_stale_days_threshold")]
    pub stale_days_threshold: u32,
    #[serde(default)]
    pub rules: Vec<SortRule>,
    #[serde(default)]
    pub onboarding_completed: bool,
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
            stale_days_threshold: DEFAULT_STALE_DAYS_THRESHOLD,
            rules: Vec::new(),
            onboarding_completed: false,
        }
    }
}

pub fn load_config(path: &Path) -> AppConfig {
    match fs::read_to_string(path) {
        Ok(contents) => match serde_json::from_str(&contents) {
            Ok(cfg) => cfg,
            Err(_) => {
                // Preserve corrupt config before falling back to defaults.
                let backup = path.with_extension("json.corrupt");
                let _ = fs::copy(path, backup);
                AppConfig::default()
            }
        },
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
    let tmp_path = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to write config temp file: {e}"))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write config file: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync config file: {e}"))?;
    }
    if fs::rename(&tmp_path, path).is_err() {
        fs::write(path, json).map_err(|e| format!("Failed to write config file: {e}"))?;
        let _ = fs::remove_file(&tmp_path);
    }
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
        assert_eq!(cfg.stale_days_threshold, 90);
        assert!(cfg.rules.is_empty());
        assert!(!cfg.onboarding_completed);
        assert!(cfg.pinned_destinations.is_empty());
        assert!(cfg.recent_folders.is_empty());
    }

    #[test]
    fn legacy_config_json_without_new_fields_loads_defaults() {
        let dir = tempdir().unwrap();
        let legacy = dir.path().join("config.json");
        fs::write(
            &legacy,
            r#"{
                "pinnedDestinations": [],
                "recentFolders": ["C:\\Downloads"],
                "largeFileThresholdBytes": 50000000,
                "includeSubfolders": true,
                "skipSystemJunk": false
            }"#,
        )
        .unwrap();

        let loaded = load_config(&legacy);
        assert_eq!(loaded.recent_folders, vec!["C:\\Downloads".to_string()]);
        assert_eq!(loaded.large_file_threshold_bytes, 50_000_000);
        assert!(loaded.include_subfolders);
        assert!(!loaded.skip_system_junk);
        assert_eq!(loaded.stale_days_threshold, 90);
        assert!(loaded.rules.is_empty());
        assert!(!loaded.onboarding_completed);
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
            stale_days_threshold: 45,
            rules: vec![SortRule {
                id: "rule-1".to_string(),
                name: "Old installers".to_string(),
                enabled: true,
                match_extensions: vec!["exe".to_string()],
                match_name_contains: None,
                match_category: None,
                min_size_bytes: None,
                min_age_days: Some(30),
                action: RuleAction::Trash,
            }],
            onboarding_completed: true,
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
