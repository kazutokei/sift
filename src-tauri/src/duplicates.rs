use crate::scanner::ScannedFile;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

const PARTIAL_CHUNK_BYTES: u64 = 64 * 1024;
const FULL_PARTIAL_THRESHOLD_BYTES: u64 = 128 * 1024;
const HASH_BUFFER_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub size_bytes: u64,
    pub files: Vec<ScannedFile>,
    pub reclaimable_bytes: u64,
}

enum HashOutcome {
    Hash(String),
    Skipped,
    Cancelled,
}

fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn hash_up_to(
    file: &mut File,
    hasher: &mut Sha256,
    max_bytes: Option<u64>,
    cancel: &AtomicBool,
    buf: &mut [u8],
) -> Result<bool, io::Error> {
    let mut remaining = max_bytes;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Ok(false);
        }

        let to_read = match remaining {
            Some(0) => break,
            Some(rem) => rem.min(buf.len() as u64) as usize,
            None => buf.len(),
        };

        let n = file.read(&mut buf[..to_read])?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);

        if let Some(rem) = remaining.as_mut() {
            *rem -= n as u64;
        }
    }
    Ok(true)
}

fn is_cloud_placeholder(meta: &fs_meta::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
        const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
        const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
        let attrs = meta.file_attributes();
        (attrs
            & (FILE_ATTRIBUTE_OFFLINE
                | FILE_ATTRIBUTE_RECALL_ON_OPEN
                | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS))
            != 0
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

use std::fs as fs_meta;

fn compute_partial_hash(path: &str, cancel: &AtomicBool) -> HashOutcome {
    if cancel.load(Ordering::Relaxed) {
        return HashOutcome::Cancelled;
    }

    let meta = match fs_meta::symlink_metadata(path) {
        Ok(m) if m.is_file() && !is_cloud_placeholder(&m) => m,
        _ => return HashOutcome::Skipped,
    };
    let len = meta.len();

    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(_) => return HashOutcome::Skipped,
    };

    let mut hasher = Sha256::new();
    let mut buf = [0u8; HASH_BUFFER_BYTES];

    if len <= FULL_PARTIAL_THRESHOLD_BYTES {
        match hash_up_to(&mut file, &mut hasher, None, cancel, &mut buf) {
            Ok(true) => HashOutcome::Hash(to_hex(&hasher.finalize())),
            Ok(false) => HashOutcome::Cancelled,
            Err(_) => HashOutcome::Skipped,
        }
    } else {
        match hash_up_to(
            &mut file,
            &mut hasher,
            Some(PARTIAL_CHUNK_BYTES),
            cancel,
            &mut buf,
        ) {
            Ok(true) => {}
            Ok(false) => return HashOutcome::Cancelled,
            Err(_) => return HashOutcome::Skipped,
        }

        if file
            .seek(SeekFrom::End(-(PARTIAL_CHUNK_BYTES as i64)))
            .is_err()
        {
            return HashOutcome::Skipped;
        }

        match hash_up_to(
            &mut file,
            &mut hasher,
            Some(PARTIAL_CHUNK_BYTES),
            cancel,
            &mut buf,
        ) {
            Ok(true) => HashOutcome::Hash(to_hex(&hasher.finalize())),
            Ok(false) => HashOutcome::Cancelled,
            Err(_) => HashOutcome::Skipped,
        }
    }
}

fn compute_full_hash(path: &str, cancel: &AtomicBool) -> HashOutcome {
    if cancel.load(Ordering::Relaxed) {
        return HashOutcome::Cancelled;
    }

    match fs_meta::symlink_metadata(path) {
        Ok(m) if m.is_file() && !is_cloud_placeholder(&m) => {}
        _ => return HashOutcome::Skipped,
    }

    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(_) => return HashOutcome::Skipped,
    };

    let mut hasher = Sha256::new();
    let mut buf = [0u8; HASH_BUFFER_BYTES];

    match hash_up_to(&mut file, &mut hasher, None, cancel, &mut buf) {
        Ok(true) => HashOutcome::Hash(to_hex(&hasher.finalize())),
        Ok(false) => HashOutcome::Cancelled,
        Err(_) => HashOutcome::Skipped,
    }
}

pub fn find_duplicates(
    files: &[ScannedFile],
    cancel: &AtomicBool,
    on_progress: impl Fn(&str, u64, u64) + Sync,
) -> Result<Vec<DuplicateGroup>, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".to_string());
    }

    // Stage 1: Group non-empty files by exact byte size.
    let mut by_size: HashMap<u64, Vec<&ScannedFile>> = HashMap::new();
    for file in files {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }
        if file.size_bytes > 0 {
            by_size.entry(file.size_bytes).or_default().push(file);
        }
    }
    let total_files = files.len() as u64;
    on_progress("sizing", total_files, total_files);

    let size_candidates: Vec<&ScannedFile> = by_size
        .into_values()
        .filter(|group| group.len() >= 2)
        .flatten()
        .collect();

    if size_candidates.is_empty() {
        return Ok(Vec::new());
    }

    // Stage 2: Parallel partial SHA-256 (first 64 KB + last 64 KB; full once if <= 128 KB).
    let partial_total = size_candidates.len() as u64;
    let partial_done = AtomicU64::new(0);
    on_progress("partial_hash", 0, partial_total);

    let io_pool = rayon::ThreadPoolBuilder::new().num_threads(4).build().ok();
    let run_partial = || {
        size_candidates
            .par_iter()
            .map(|&file| {
                let outcome = compute_partial_hash(&file.path, cancel);
                let done = partial_done.fetch_add(1, Ordering::Relaxed) + 1;
                on_progress("partial_hash", done, partial_total);
                match outcome {
                    HashOutcome::Hash(hash) => Ok(Some(((file.size_bytes, hash), file))),
                    HashOutcome::Skipped => Ok(None),
                    HashOutcome::Cancelled => Err("cancelled".to_string()),
                }
            })
            .collect::<Result<Vec<_>, String>>()
    };
    let partial_results = match &io_pool {
        Some(pool) => pool.install(run_partial)?,
        None => run_partial()?,
    };

    let mut by_partial: HashMap<(u64, String), Vec<&ScannedFile>> = HashMap::new();
    for entry in partial_results.into_iter().flatten() {
        by_partial.entry(entry.0).or_default().push(entry.1);
    }

    // Files <= 128 KB were already hashed in full during Stage 2; promote them directly.
    let mut by_full: HashMap<(u64, String), Vec<&ScannedFile>> = HashMap::new();
    let mut full_candidates: Vec<&ScannedFile> = Vec::new();
    for (key, group) in by_partial {
        if group.len() < 2 {
            continue;
        }
        if key.0 <= FULL_PARTIAL_THRESHOLD_BYTES {
            by_full.insert(key, group);
        } else {
            full_candidates.extend(group);
        }
    }

    if !full_candidates.is_empty() {
        // Stage 3: Parallel full streaming SHA-256 (64 KB buffer) for partial-hash matches > 128 KB.
        let full_total = full_candidates.len() as u64;
        let full_done = AtomicU64::new(0);
        on_progress("full_hash", 0, full_total);

        let run_full = || {
            full_candidates
                .par_iter()
                .map(|&file| {
                    let outcome = compute_full_hash(&file.path, cancel);
                    let done = full_done.fetch_add(1, Ordering::Relaxed) + 1;
                    on_progress("full_hash", done, full_total);
                    match outcome {
                        HashOutcome::Hash(hash) => Ok(Some(((file.size_bytes, hash), file))),
                        HashOutcome::Skipped => Ok(None),
                        HashOutcome::Cancelled => Err("cancelled".to_string()),
                    }
                })
                .collect::<Result<Vec<_>, String>>()
        };
        let full_results = match &io_pool {
            Some(pool) => pool.install(run_full)?,
            None => run_full()?,
        };

        for entry in full_results.into_iter().flatten() {
            by_full.entry(entry.0).or_default().push(entry.1);
        }
    }

    if by_full.is_empty() {
        return Ok(Vec::new());
    }

    let mut groups: Vec<DuplicateGroup> = by_full
        .into_iter()
        .filter(|(_, group)| group.len() >= 2)
        .map(|((size_bytes, hash), group)| {
            let mut group_files: Vec<ScannedFile> = group.into_iter().cloned().collect();
            group_files.sort_by(|a, b| {
                b.modified_ms
                    .cmp(&a.modified_ms)
                    .then_with(|| a.path.cmp(&b.path))
            });
            let reclaimable_bytes = size_bytes.saturating_mul(group_files.len() as u64 - 1);
            DuplicateGroup {
                hash,
                size_bytes,
                files: group_files,
                reclaimable_bytes,
            }
        })
        .collect();

    groups.sort_by(|a, b| {
        b.reclaimable_bytes
            .cmp(&a.reclaimable_bytes)
            .then_with(|| a.hash.cmp(&b.hash))
    });

    Ok(groups)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scanner::FileCategory;
    use std::fs;
    use tempfile::tempdir;

    fn make_scanned_file(path: &std::path::Path, size_bytes: u64, modified_ms: i64) -> ScannedFile {
        ScannedFile {
            path: path.to_string_lossy().into_owned(),
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
            extension: path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase(),
            size_bytes,
            modified_ms,
            created_ms: modified_ms,
            category: FileCategory::Other,
            is_large: false,
            is_stale: false,
        }
    }

    #[test]
    fn groups_exact_duplicates_and_computes_reclaimable_bytes() {
        let dir = tempdir().unwrap();
        let data = vec![0xABu8; 1024];
        let p1 = dir.path().join("a.bin");
        let p2 = dir.path().join("b.bin");
        let p3 = dir.path().join("c.bin");
        fs::write(&p1, &data).unwrap();
        fs::write(&p2, &data).unwrap();
        fs::write(&p3, &data).unwrap();

        let files = vec![
            make_scanned_file(&p1, 1024, 1_000),
            make_scanned_file(&p2, 1024, 3_000),
            make_scanned_file(&p3, 1024, 2_000),
        ];

        let cancel = AtomicBool::new(false);
        let groups = find_duplicates(&files, &cancel, |_, _, _| {}).unwrap();

        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].size_bytes, 1024);
        assert_eq!(groups[0].reclaimable_bytes, 2048);
        assert_eq!(groups[0].files.len(), 3);
        assert_eq!(groups[0].files[0].modified_ms, 3_000);
        assert_eq!(groups[0].files[1].modified_ms, 2_000);
        assert_eq!(groups[0].files[2].modified_ms, 1_000);
    }

    #[test]
    fn ignores_zero_byte_and_unique_size_files() {
        let dir = tempdir().unwrap();
        let z1 = dir.path().join("empty1.txt");
        let z2 = dir.path().join("empty2.txt");
        let uniq = dir.path().join("unique.bin");
        fs::write(&z1, b"").unwrap();
        fs::write(&z2, b"").unwrap();
        fs::write(&uniq, b"unique-content").unwrap();

        let files = vec![
            make_scanned_file(&z1, 0, 1_000),
            make_scanned_file(&z2, 0, 2_000),
            make_scanned_file(&uniq, 14, 3_000),
        ];

        let cancel = AtomicBool::new(false);
        let groups = find_duplicates(&files, &cancel, |_, _, _| {}).unwrap();
        assert!(groups.is_empty());
    }

    #[test]
    fn rejects_same_size_same_ends_different_middle() {
        let dir = tempdir().unwrap();
        let size = 256 * 1024usize;
        let data_a = vec![0x42u8; size];
        let mut data_b = data_a.clone();
        data_b[128 * 1024] = 0x43;

        let p1 = dir.path().join("first.bin");
        let p2 = dir.path().join("second.bin");
        fs::write(&p1, &data_a).unwrap();
        fs::write(&p2, &data_b).unwrap();

        let files = vec![
            make_scanned_file(&p1, size as u64, 1_000),
            make_scanned_file(&p2, size as u64, 2_000),
        ];

        let cancel = AtomicBool::new(false);
        let groups = find_duplicates(&files, &cancel, |_, _, _| {}).unwrap();
        assert!(groups.is_empty());
    }

    #[test]
    fn cancels_mid_scan_when_flag_is_set() {
        let dir = tempdir().unwrap();
        let p1 = dir.path().join("a.bin");
        let p2 = dir.path().join("b.bin");
        fs::write(&p1, vec![1u8; 512]).unwrap();
        fs::write(&p2, vec![1u8; 512]).unwrap();

        let files = vec![
            make_scanned_file(&p1, 512, 1_000),
            make_scanned_file(&p2, 512, 2_000),
        ];

        let cancel = AtomicBool::new(true);
        let res = find_duplicates(&files, &cancel, |_, _, _| {});
        assert_eq!(res, Err("cancelled".to_string()));
    }
}
