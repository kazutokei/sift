use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use zip::ZipArchive;

pub const MAX_TEXT_PREVIEW_BYTES: usize = 65_536;
pub const MAX_ZIP_PREVIEW_ENTRIES: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreview {
    pub content: String,
    pub truncated: bool,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryInfo {
    pub name: String,
    pub uncompressed_bytes: u64,
    pub is_dir: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipPreview {
    pub entries: Vec<ZipEntryInfo>,
    pub total_entries: usize,
    pub truncated: bool,
}

/// Read up to `MAX_TEXT_PREVIEW_BYTES` bytes from `path` and decode lossily as UTF-8.
pub fn read_text_preview(path: &Path) -> Result<TextPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open file: {e}"))?;
    let total_bytes = file
        .metadata()
        .map_err(|e| format!("Failed to read file metadata: {e}"))?
        .len();

    let mut buf = Vec::with_capacity((total_bytes as usize).min(MAX_TEXT_PREVIEW_BYTES));
    file.take(MAX_TEXT_PREVIEW_BYTES as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read file: {e}"))?;

    let content = String::from_utf8_lossy(&buf).into_owned();
    let truncated = total_bytes > MAX_TEXT_PREVIEW_BYTES as u64;

    Ok(TextPreview {
        content,
        truncated,
        total_bytes,
    })
}

/// Inspect a ZIP archive's central directory without decompressing or extracting entries.
pub fn read_zip_preview(path: &Path) -> Result<ZipPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open ZIP file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Failed to read ZIP archive: {e}"))?;

    let total_entries = archive.len();
    let truncated = total_entries > MAX_ZIP_PREVIEW_ENTRIES;
    let count = total_entries.min(MAX_ZIP_PREVIEW_ENTRIES);

    let mut entries = Vec::with_capacity(count);
    for i in 0..count {
        let entry = archive
            .by_index_raw(i)
            .map_err(|e| format!("Failed to read ZIP entry {i}: {e}"))?;
        entries.push(ZipEntryInfo {
            name: entry.name().to_string(),
            uncompressed_bytes: entry.size(),
            is_dir: entry.is_dir(),
        });
    }

    Ok(ZipPreview {
        entries,
        total_entries,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;
    use tempfile::TempDir;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    #[test]
    fn text_preview_caps_at_64kb_and_sets_truncated() {
        let dir = TempDir::new().expect("temp dir");
        let file_path = dir.path().join("large.txt");
        let data = vec![b'a'; 81_920];
        fs::write(&file_path, &data).expect("write test file");

        let preview = read_text_preview(&file_path).expect("text preview");
        assert!(preview.truncated);
        assert_eq!(preview.total_bytes, 81_920);
        assert!(preview.content.len() <= MAX_TEXT_PREVIEW_BYTES);
    }

    #[test]
    fn text_preview_handles_invalid_utf8_lossily() {
        let dir = TempDir::new().expect("temp dir");
        let file_path = dir.path().join("invalid_utf8.txt");
        fs::write(&file_path, [0x66, 0xFF, 0x6F]).expect("write invalid utf8");

        let preview = read_text_preview(&file_path).expect("lossy text preview");
        assert!(!preview.truncated);
        assert_eq!(preview.total_bytes, 3);
        assert!(preview.content.contains('\u{FFFD}'));
        assert_eq!(preview.content, "f\u{FFFD}o");
    }

    #[test]
    fn zip_preview_lists_entries_and_caps_at_200() {
        let dir = TempDir::new().expect("temp dir");
        let zip_path = dir.path().join("many.zip");

        {
            let file = fs::File::create(&zip_path).expect("create zip");
            let mut writer = ZipWriter::new(file);
            let options = SimpleFileOptions::default();
            for i in 0..210 {
                let name = format!("entry_{i:03}.txt");
                writer.start_file(name, options).expect("start file");
                writer.write_all(b"hello").expect("write entry");
            }
            writer.finish().expect("finish zip");
        }

        let preview = read_zip_preview(&zip_path).expect("zip preview");
        assert_eq!(preview.total_entries, 210);
        assert_eq!(preview.entries.len(), 200);
        assert!(preview.truncated);

        let disk_entries: Vec<_> = fs::read_dir(dir.path())
            .expect("read temp dir")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect entries");
        assert_eq!(disk_entries.len(), 1);
    }

    #[test]
    fn zip_preview_returns_error_for_corrupt_archive() {
        let dir = TempDir::new().expect("temp dir");
        let corrupt_path = dir.path().join("corrupt.zip");
        fs::write(&corrupt_path, b"not a valid zip archive at all 1234567890")
            .expect("write corrupt file");

        let result = read_zip_preview(&corrupt_path);
        assert!(result.is_err());
    }
}
