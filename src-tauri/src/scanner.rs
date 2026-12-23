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

const MS_PER_DAY: i64 = 86_400_000;

fn default_stale_days() -> u32 {
    90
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
    #[serde(default)]
    pub is_stale: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOptions {
    pub include_subfolders: bool,
    pub skip_system_junk: bool,
    pub large_file_threshold_bytes: u64,
    #[serde(default = "default_stale_days")]
    pub stale_days_threshold: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmptyFolder {
    pub path: String,
    pub name: String,
    pub modified_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BucketSummary {
    pub category: FileCategory,
    pub count: u64,
    pub total_bytes: u64,
}

pub use crate::duplicates::DuplicateGroup;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root_path: String,
    pub files: Vec<ScannedFile>,
    pub bucket_summaries: Vec<BucketSummary>,
    pub large_count: u64,
    pub large_bytes: u64,
    pub stale_count: u64,
    pub stale_bytes: u64,
    pub empty_folders: Vec<EmptyFolder>,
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
        "zip" | "rar" | "7z" | "gz" | "tar" | "tgz" | "jar" | "apk" | "cbz" | "vsix" | "whl"
        | "nupkg" | "crx" | "xpi" | "mcpack" | "mcworld" => FileCategory::Archives,
        "png" | "jpg" | "jpeg" | "jfif" | "jpe" | "webp" | "gif" | "bmp" | "ico" | "cur"
        | "svg" | "avif" | "apng" | "heic" | "heif" | "tiff" | "tif" | "cr2" | "nef" | "arw"
        | "dng" | "mp4" | "webm" | "mov" | "mkv" | "m4v" | "ogv" | "avi" | "mp3" | "wav"
        | "ogg" | "flac" | "m4a" | "aac" | "opus" | "weba" | "ttf" | "otf" | "woff" | "woff2"
        | "psd" | "ai" | "fig" | "sketch" | "blend" | "fbx" | "obj" | "mtl" | "glb" | "gltf"
        | "stl" => FileCategory::MediaAssets,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "rtf" | "epub" | "eml" | "ics" | "vcf" | "url" | "txt" | "md" | "mdx" | "rst"
        | "adoc" | "org" | "tex" | "bib" | "json" | "jsonl" | "ndjson" | "geojson" | "csv"
        | "tsv" | "xml" | "kml" | "gpx" | "yaml" | "yml" | "toml" | "ini" | "cfg" | "conf"
        | "env" | "properties" | "reg" | "inf" | "diff" | "patch" | "js" | "ts" | "tsx"
        | "jsx" | "py" | "rs" | "go" | "java" | "c" | "cpp" | "h" | "hpp" | "cs" | "rb"
        | "php" | "swift" | "kt" | "lua" | "dart" | "scala" | "zig" | "nim" | "ex" | "exs"
        | "erl" | "clj" | "groovy" | "pl" | "pm" | "proto" | "graphql" | "gql" | "prisma"
        | "tf" | "tfvars" | "hcl" | "nix" | "cmake" | "gradle" | "vue" | "svelte" | "html"
        | "css" | "scss" | "less" | "log" | "sql" | "sh" | "bash" | "zsh" | "fish" | "ps1"
        | "bat" | "cmd" | "awk" | "srt" | "vtt" | "ass" | "ssa" | "nfo" => {
            FileCategory::Documents
        }
        _ => FileCategory::Other,
    }
}

pub fn summarize_scan(files: &[ScannedFile]) -> (Vec<BucketSummary>, u64, u64, u64, u64) {
    let mut counts = [0u64; 5];
    let mut totals = [0u64; 5];
    let mut large_count = 0u64;
    let mut large_bytes = 0u64;
    let mut stale_count = 0u64;
    let mut stale_bytes = 0u64;

    for file in files {
        let idx = match file.category {
            FileCategory::Installers => 0,
            FileCategory::Archives => 1,
            FileCategory::MediaAssets => 2,
            FileCategory::Documents => 3,
            FileCategory::Other => 4,
        };
        counts[idx] += 1;
        totals[idx] = totals[idx].saturating_add(file.size_bytes);

        if file.is_large {
            large_count += 1;
            large_bytes = large_bytes.saturating_add(file.size_bytes);
        }
        if file.is_stale {
            stale_count += 1;
            stale_bytes = stale_bytes.saturating_add(file.size_bytes);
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

    (summaries, large_count, large_bytes, stale_count, stale_bytes)
}

#[cfg(test)]
pub fn summarize_buckets(files: &[ScannedFile]) -> (Vec<BucketSummary>, u64, u64) {
    let (summaries, large_count, large_bytes, _, _) = summarize_scan(files);
    (summaries, large_count, large_bytes)
}

const MAX_EMPTY_CHECK_DEPTH: usize = 64;

fn should_skip_empty_check_dir(name: &str) -> bool {
    name.eq_ignore_ascii_case(".git")
        || name.eq_ignore_ascii_case(".hg")
        || name.eq_ignore_ascii_case(".svn")
        || name.eq_ignore_ascii_case("node_modules")
}

/// Fast iterative early-return check used before trashing an empty folder.
pub fn still_empty(path: &Path, skip_system_junk: bool) -> bool {
    let mut stack = vec![(path.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        if depth > MAX_EMPTY_CHECK_DEPTH {
            return false;
        }
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => return false,
        };
        for entry_res in entries {
            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => return false,
            };
            let file_type = match entry.file_type() {
                Ok(ft) => ft,
                Err(_) => return false,
            };
            if file_type.is_symlink() {
                return false;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if file_type.is_dir() {
                if should_skip_empty_check_dir(&name) {
                    return false;
                }
                stack.push((entry.path(), depth + 1));
            } else if !(skip_system_junk && is_system_junk(&name)) {
                return false;
            }
        }
    }
    true
}

/// Iterative post-order traversal that collects top-most empty folders without risking stack overflow.
fn check_dir_empty_iter(
    root_dir: &Path,
    skip_system_junk: bool,
    cancel: &AtomicBool,
    out_empty_roots: &mut Vec<EmptyFolder>,
) -> Result<bool, String> {
    struct Frame {
        path: std::path::PathBuf,
        name: String,
        depth: usize,
        expanded: bool,
        has_non_empty: bool,
        children: Vec<std::path::PathBuf>,
        child_empties: Vec<EmptyFolder>,
    }

    let mut frames: Vec<Frame> = vec![Frame {
        path: root_dir.to_path_buf(),
        name: root_dir
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        depth: 0,
        expanded: false,
        has_non_empty: false,
        children: Vec::new(),
        child_empties: Vec::new(),
    }];

    while let Some(frame) = frames.last_mut() {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }

        if !frame.expanded {
            frame.expanded = true;
            if frame.depth > MAX_EMPTY_CHECK_DEPTH {
                frame.has_non_empty = true;
            } else {
                match std::fs::read_dir(&frame.path) {
                    Ok(entries) => {
                        for entry_res in entries {
                            if cancel.load(Ordering::Relaxed) {
                                return Err("cancelled".to_string());
                            }
                            let entry = match entry_res {
                                Ok(e) => e,
                                Err(_) => {
                                    frame.has_non_empty = true;
                                    continue;
                                }
                            };
                            let file_type = match entry.file_type() {
                                Ok(ft) => ft,
                                Err(_) => {
                                    frame.has_non_empty = true;
                                    continue;
                                }
                            };
                            if file_type.is_symlink() {
                                frame.has_non_empty = true;
                                continue;
                            }
                            let name = entry.file_name().to_string_lossy().into_owned();
                            if file_type.is_dir() {
                                if should_skip_empty_check_dir(&name) {
                                    frame.has_non_empty = true;
                                } else {
                                    frame.children.push(entry.path());
                                }
                            } else if !(skip_system_junk && is_system_junk(&name)) {
                                frame.has_non_empty = true;
                            }
                        }
                    }
                    Err(_) => {
                        frame.has_non_empty = true;
                    }
                }
            }
        }

        if let Some(child_path) = frame.children.pop() {
            let child_name = child_path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let next_depth = frame.depth + 1;
            frames.push(Frame {
                path: child_path,
                name: child_name,
                depth: next_depth,
                expanded: false,
                has_non_empty: false,
                children: Vec::new(),
                child_empties: Vec::new(),
            });
            continue;
        }

        let finished = frames.pop().unwrap();
        let is_empty = !finished.has_non_empty;

        if let Some(parent) = frames.last_mut() {
            if is_empty {
                let modified_ms = std::fs::metadata(&finished.path)
                    .map(|m| system_time_to_ms(m.modified()))
                    .unwrap_or(0);
                parent.child_empties.push(EmptyFolder {
                    path: finished.path.to_string_lossy().into_owned(),
                    name: finished.name,
                    modified_ms,
                });
            } else {
                parent.has_non_empty = true;
                parent.child_empties.extend(finished.child_empties);
            }
        } else {
            if !is_empty {
                out_empty_roots.extend(finished.child_empties);
            }
            return Ok(is_empty);
        }
    }

    Ok(false)
}

pub fn find_empty_folders(
    root: &Path,
    skip_system_junk: bool,
    cancel: &AtomicBool,
) -> Result<Vec<EmptyFolder>, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".to_string());
    }
    if !root.is_dir() {
        return Ok(Vec::new());
    }

    let entries = match std::fs::read_dir(root) {
        Ok(e) => e,
        Err(_) => return Ok(Vec::new()),
    };

    let mut result = Vec::new();
    for entry_res in entries {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if !file_type.is_dir() || file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if should_skip_empty_check_dir(&name) {
            continue;
        }

        let sub_path = entry.path();
        let mut nested_empty = Vec::new();
        let is_empty = check_dir_empty_iter(&sub_path, skip_system_junk, cancel, &mut nested_empty)?;
        if is_empty {
            let modified_ms = entry
                .metadata()
                .map(|m| system_time_to_ms(m.modified()))
                .unwrap_or(0);
            result.push(EmptyFolder {
                path: sub_path.to_string_lossy().into_owned(),
                name,
                modified_ms,
            });
        } else {
            result.extend(nested_empty);
        }
    }

    result.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(result)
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
    let now_ms = system_time_to_ms(Ok(SystemTime::now()));
    let stale_cutoff_ms = if options.stale_days_threshold > 0 {
        now_ms.saturating_sub(i64::from(options.stale_days_threshold).saturating_mul(MS_PER_DAY))
    } else {
        i64::MAX
    };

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
        let is_stale = options.stale_days_threshold > 0 && modified_ms > 0 && modified_ms <= stale_cutoff_ms;

        files.push(ScannedFile {
            path: entry.path().to_string_lossy().into_owned(),
            name,
            extension,
            size_bytes,
            modified_ms,
            created_ms,
            category,
            is_large,
            is_stale,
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
            stale_days_threshold: 90,
        };
        let (files, skipped) = scan_folder(dir.path(), &skip_opts, &cancel, |_| {}).unwrap();
        assert_eq!(skipped, 0);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].name, "keep.txt");

        let keep_opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: false,
            large_file_threshold_bytes: 100,
            stale_days_threshold: 90,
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
            stale_days_threshold: 90,
        };
        let (files_top, _) = scan_folder(dir.path(), &top_only, &cancel, |_| {}).unwrap();
        assert_eq!(files_top.len(), 1);
        assert_eq!(files_top[0].name, "top.txt");

        let recursive = ScanOptions {
            include_subfolders: true,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
            stale_days_threshold: 90,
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
            stale_days_threshold: 90,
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
            stale_days_threshold: 90,
        };

        let res = scan_folder(dir.path(), &opts, &cancel, |_| {});
        assert_eq!(res, Err("cancelled".to_string()));
    }

    #[test]
    fn finds_topmost_empty_and_junk_only_folders() {
        let dir = tempdir().unwrap();
        let empty_nested = dir.path().join("EmptyOuter").join("EmptyInner");
        fs::create_dir_all(&empty_nested).unwrap();

        let junk_only = dir.path().join("JunkOnly");
        fs::create_dir_all(&junk_only).unwrap();
        fs::write(junk_only.join("Thumbs.db"), b"junk").unwrap();

        let non_empty = dir.path().join("HasFiles");
        fs::create_dir_all(non_empty.join("EmptyChild")).unwrap();
        fs::write(non_empty.join("keep.txt"), b"hello").unwrap();

        let cancel = AtomicBool::new(false);
        let found = find_empty_folders(dir.path(), true, &cancel).unwrap();
        let names: Vec<&str> = found.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, vec!["EmptyOuter", "EmptyChild", "JunkOnly"]);
    }

    #[test]
    fn marks_stale_files_older_than_threshold() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("fresh.txt"), b"new").unwrap();

        let cancel = AtomicBool::new(false);
        let opts = ScanOptions {
            include_subfolders: false,
            skip_system_junk: true,
            large_file_threshold_bytes: 100,
            stale_days_threshold: 90,
        };

        let (files, _) = scan_folder(dir.path(), &opts, &cancel, |_| {}).unwrap();
        let fresh = files.iter().find(|f| f.name == "fresh.txt").unwrap();
        assert!(!fresh.is_stale);

        let now_ms = system_time_to_ms(Ok(SystemTime::now()));
        let old = ScannedFile {
            modified_ms: now_ms - 100 * MS_PER_DAY,
            is_stale: true,
            ..fresh.clone()
        };
        let (_, _, _, stale_count, stale_bytes) = summarize_scan(&[fresh.clone(), old]);
        assert_eq!(stale_count, 1);
        assert_eq!(stale_bytes, 3);
    }
}
