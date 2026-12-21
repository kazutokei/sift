use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSuggestion {
    pub target_folder: Option<String>,
    pub suggested_name: Option<String>,
    pub reason: String,
}

pub trait SuggestionProvider: Send + Sync {
    fn suggest(&self, file_path: &Path) -> Result<Option<FileSuggestion>, String>;
}
