use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileCategory {
    Installers,
    Archives,
    MediaAssets,
    Documents,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedFile {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_ms: i64,
    pub created_ms: i64,
    pub category: FileCategory,
    pub is_large: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOptions {
    pub include_subfolders: bool,
    pub skip_system_junk: bool,
    pub large_file_threshold_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BucketSummary {
    pub category: FileCategory,
    pub count: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub size_bytes: u64,
    pub files: Vec<ScannedFile>,
    pub reclaimable_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root_path: String,
    pub files: Vec<ScannedFile>,
    pub bucket_summaries: Vec<BucketSummary>,
    pub large_count: u64,
    pub large_bytes: u64,
    pub duplicates: Vec<DuplicateGroup>,
    pub duplicate_reclaimable_bytes: u64,
    pub skipped_errors: u64,
}

const ALL_CATEGORIES: [FileCategory; 5] = [
    FileCategory::Installers,
    FileCategory::Archives,
    FileCategory::MediaAssets,
    FileCategory::Documents,
    FileCategory::Other,
];

pub fn is_system_junk(name: &str) -> bool {
    name.eq_ignore_ascii_case("desktop.ini")
        || name.eq_ignore_ascii_case("thumbs.db")
        || name.eq_ignore_ascii_case(".ds_store")
}

pub fn classify_extension(file_name: &str, ext: &str) -> FileCategory {
    if file_name.to_ascii_lowercase().ends_with(".tar.gz") {
        return FileCategory::Archives;
    }

    let normalized = ext.trim_start_matches('.').to_ascii_lowercase();
    match normalized.as_str() {
        "exe" | "msi" | "msix" | "dmg" => FileCategory::Installers,
        "zip" | "rar" | "7z" | "gz" => FileCategory::Archives,
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "ico" | "svg" | "avif" | "tiff"
        | "tif" | "mp4" | "webm" | "mov" | "mkv" | "avi" | "mp3" | "wav" | "ogg" | "flac"
        | "m4a" | "aac" | "ttf" | "otf" | "woff" | "woff2" | "psd" | "ai" | "fig" | "sketch"
        | "blend" | "fbx" | "obj" | "glb" | "gltf" | "stl" => FileCategory::MediaAssets,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "rtf" | "txt"
        | "md" | "json" | "csv" | "xml" | "yaml" | "yml" | "toml" | "js" | "ts" | "tsx"
        | "jsx" | "py" | "rs" | "html" | "css" | "log" | "sql" | "sh" | "ps1" => {
            FileCategory::Documents
        }
        _ => FileCategory::Other,
    }
}

pub fn summarize_buckets(files: &[ScannedFile]) -> (Vec<BucketSummary>, u64, u64) {
    let mut counts = [0u64; 5];
    let mut totals = [0u64; 5];
    let mut large_count = 0u64;
    let mut large_bytes = 0u64;

    for file in files {
        let idx = match file.category {
            FileCategory::Installers => 0,
            FileCategory::Archives => 1,
            FileCategory::MediaAssets => 2,
            FileCategory::Documents => 3,
            FileCategory::Other => 4,
        };
        counts[idx] += 1;
        totals[idx] += file.size_bytes;

        if file.is_large {
            large_count += 1;
            large_bytes += file.size_bytes;
        }
    }

    let summaries = ALL_CATEGORIES
        .iter()
        .enumerate()
        .map(|(idx, &category)| BucketSummary {
            category,
            count: counts[idx],
            total_bytes: totals[idx],
        })
        .collect();

    (summaries, large_count, large_bytes)
}

fn system_time_to_ms(time: std::io::Result<SystemTime>) -> i64 {
    match time {
        Ok(t) => match t.duration_since(UNIX_EPOCH) {
            Ok(duration) => i64::try_from(duration.as_millis()).unwrap_or(0),
            Err(_) => 0,
        },
        Err(_) => 0,
    }
}

pub fn scan_folder(
    root: &Path,
    options: &ScanOptions,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64),
) -> Result<(Vec<ScannedFile>, u64), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".to_string());
    }
    if !root.exists() {
        return Err(format!("Folder does not exist: {}", root.display()));
    }
    if !root.is_dir() {
        return Err(format!("Path is not a directory: {}", root.display()));
    }

    let max_depth = if options.include_subfolders {
        usize::MAX
    } else {
        1
    };

    let mut files = Vec::new();
    let mut skipped_errors = 0u64;

    for entry_res in WalkDir::new(root).follow_links(false).max_depth(max_depth) {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }

        let entry = match entry_res {
            Ok(entry) => entry,
            Err(_) => {
                skipped_errors += 1;
                continue;
            }
        };

        let file_type = entry.file_type();
        if file_type.is_dir() || file_type.is_symlink() || entry.path_is_symlink() || !file_type.is_file() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().into_owned();
        if options.skip_system_junk && is_system_junk(&name) {
            continue;
        }

        let metadata = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => {
                skipped_errors += 1;
                continue;
            }
        };

        let size_bytes = metadata.len();
        let modified_ms = system_time_to_ms(metadata.modified());
        let created_ms = system_time_to_ms(metadata.created());
        let extension = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let category = classify_extension(&name, &extension);
        let is_large = size_bytes >= options.large_file_threshold_bytes;

        files.push(ScannedFile {
            path: entry.path().to_string_lossy().into_owned(),
            name,
            extension,
            size_bytes,
            modified_ms,
            created_ms,
            category,
            is_large,
        });

        on_progress(files.len() as u64);
    }

    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok((files, skipped_errors))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn classifies_spec_extensions() {
        for (name, ext) in [
            ("setup.exe", "exe"),
            ("installer.MSI", "MSI"),
            ("package.msix", "msix"),
            ("disk.dmg", "dmg"),
        ] {
            assert_eq!(classify_extension(name, ext), FileCategory::Installers);
        }

        for (name, ext) in [
            ("bundle.zip", "zip"),
            ("pack.rar", "rar"),
            ("archive.7z", "7z"),
            ("source.tar.gz", "gz"),
            ("SOURCE.TAR.GZ", "GZ"),
            ("logs.gz", "gz"),
        ] {
            assert_eq!(classify_extension(name, ext), FileCategory::Archives);
        }

        for (name, ext) in [
            ("photo.png", "png"),
            ("clip.mp4", "mp4"),
            ("track.mp3", "mp3"),
            ("font.ttf", "ttf"),
            ("scene.blend", "blend"),
            ("mockup.psd", "psd"),
        ] {
            assert_eq!(classify_extension(name, ext), FileCategory::MediaAssets);
        }

        for (name, ext) in [
            ("report.pdf", "pdf"),
            ("notes.docx", "docx"),
            ("readme.md", "md"),
            ("app.ts", "ts"),
            ("main.rs", "rs"),
        ] {
            assert_eq!(classify_extension(name, ext), FileCategory::Documents);
        }

        assert_eq!(classify_extension("firmware.bin", "bin"), FileCategory::Other);
        assert_eq!(classify_extension("Makefile", ""), FileCategory::Other);
    }

    #[test]
    fn filters_os_system_junk_case_insensitively() {
        assert!(is_system_junk("desktop.ini"));
        assert!(is_system_junk("DESKTOP.INI"));
        assert!(is_system_junk("Thumbs.db"));
        assert!(is_system_junk("thumbs.DB"));
        assert!(is_system_junk(".DS_Store"));
        assert!(is_system_junk(".ds_store"));
        assert!(!is_system_junk("notes.txt"));

        let dir = tempdir().unwrap();
        fs::write(dir.path().join("DESKTOP.INI"), b"junk").unwrap();
        fs::write(dir.path().join("thumbs.db"), b"junk").unwrap();
        fs::write(dir.path().join(".DS_Store"), b"junk").unwrap();
        fs::write(dir.path().join("keep.txt"), b"hello").unwrap();

        let cancel = AtomicBool::new(false);

        let skip_opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
        };
        let (files, skipped) = scan_folder(dir.path(), &skip_opts, &cancel, |_| {}).unwrap();
        assert_eq!(skipped, 0);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].name, "keep.txt");

        let keep_opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: false,
            large_file_threshold_bytes: 100,
        };
        let (files_with_junk, _) = scan_folder(dir.path(), &keep_opts, &cancel, |_| {}).unwrap();
        assert_eq!(files_with_junk.len(), 4);
    }

    #[test]
    fn respects_include_subfolders_flag() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("nested");
        fs::create_dir(&sub).unwrap();
        fs::write(dir.path().join("top.txt"), b"top").unwrap();
        fs::write(sub.join("inner.txt"), b"inner").unwrap();

        let cancel = AtomicBool::new(false);

        let top_only = ScanOptions {
            include_subfolders: false,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
        };
        let (files_top, _) = scan_folder(dir.path(), &top_only, &cancel, |_| {}).unwrap();
        assert_eq!(files_top.len(), 1);
        assert_eq!(files_top[0].name, "top.txt");

        let recursive = ScanOptions {
            include_subfolders: true,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
        };
        let (files_all, _) = scan_folder(dir.path(), &recursive, &cancel, |_| {}).unwrap();
        assert_eq!(files_all.len(), 2);
    }

    #[test]
    fn marks_large_files_at_threshold() {
        let dir = tempdir().unwrap();
        let threshold = 64u64;
        fs::write(dir.path().join("below.bin"), vec![0u8; 63]).unwrap();
        fs::write(dir.path().join("exact.bin"), vec![0u8; 64]).unwrap();

        let cancel = AtomicBool::new(false);
        let opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: true,
            large_file_threshold_bytes: threshold,
        };

        let (files, _) = scan_folder(dir.path(), &opts, &cancel, |_| {}).unwrap();
        let below = files.iter().find(|f| f.name == "below.bin").unwrap();
        let exact = files.iter().find(|f| f.name == "exact.bin").unwrap();
        assert!(!below.is_large);
        assert!(exact.is_large);

        let (summaries, large_count, large_bytes) = summarize_buckets(&files);
        assert_eq!(summaries.len(), 5);
        assert_eq!(large_count, 1);
        assert_eq!(large_bytes, 64);
    }

    #[test]
    fn cancels_when_flag_is_set() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("file.txt"), b"data").unwrap();

        let cancel = AtomicBool::new(true);
        let opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
        };

        let res = scan_folder(dir.path(), &opts, &cancel, |_| {});
        assert_eq!(res, Err("cancelled".to_string()));
    }
}
