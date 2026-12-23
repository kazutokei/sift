use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use zip::ZipArchive;

pub const MAX_TEXT_PREVIEW_BYTES: usize = 65_536;
pub const MAX_ZIP_PREVIEW_ENTRIES: usize = 200;
pub const MAX_ARCHIVE_SCAN_ENTRIES: usize = 10_000;
pub const MAX_XML_ENTRY_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_PREVIEW_XML_TOTAL_BYTES: u64 = 16 * 1024 * 1024;
pub const MAX_DOC_TEXT_CHARS: usize = 65_536;
pub const MAX_CELL_CHARS: usize = 512;
pub const MAX_PREVIEW_OUTPUT_BYTES: usize = 512 * 1024;
pub const MAX_XLSX_SHEETS: usize = 3;
pub const MAX_XLSX_ROWS: usize = 100;
pub const MAX_XLSX_COLS: usize = 20;
pub const MAX_PPTX_SLIDES: usize = 30;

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlidePreview {
    pub index: usize,
    pub lines: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetPreview {
    pub name: String,
    pub rows: Vec<Vec<String>>,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentPreview {
    pub format: String,
    pub text: Option<String>,
    pub slides: Option<Vec<SlidePreview>>,
    pub sheets: Option<Vec<SheetPreview>>,
    pub truncated: bool,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedImagePreview {
    pub data_url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub note: Option<String>,
}

/// Read up to `MAX_TEXT_PREVIEW_BYTES` bytes from `path` and decode lossily as UTF-8.
pub fn read_text_preview(path: &Path) -> Result<TextPreview, String> {
    let meta = std::fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to read file metadata: {e}"))?;
    if !meta.is_file() {
        return Err("Only regular files can be previewed as text.".to_string());
    }
    let file = File::open(path).map_err(|e| format!("Failed to open file: {e}"))?;
    let total_bytes = meta.len();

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

/// Inspect a ZIP or TAR/TAR.GZ/TGZ archive index without extracting entries to disk.
pub fn read_zip_preview(path: &Path) -> Result<ZipPreview, String> {
    let lower_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if lower_name.ends_with(".tar.gz") || lower_name.ends_with(".tgz") {
        let file = File::open(path).map_err(|e| format!("Failed to open archive: {e}"))?;
        return read_tar_entries(GzDecoder::new(file));
    }
    if lower_name.ends_with(".tar") {
        let file = File::open(path).map_err(|e| format!("Failed to open TAR archive: {e}"))?;
        return read_tar_entries(file);
    }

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

fn read_exact_or_eof<R: Read>(reader: &mut R, buf: &mut [u8]) -> Result<bool, String> {
    let mut read_total = 0;
    while read_total < buf.len() {
        match reader.read(&mut buf[read_total..]) {
            Ok(0) => {
                if read_total == 0 {
                    return Ok(false);
                }
                return Err("Unexpected end of TAR archive".to_string());
            }
            Ok(n) => read_total += n,
            Err(e) => return Err(format!("Failed to read TAR archive: {e}")),
        }
    }
    Ok(true)
}

fn skip_stream_bytes<R: Read>(reader: &mut R, mut remaining: u64) -> Result<(), String> {
    let mut scratch = [0u8; 8192];
    while remaining > 0 {
        let to_read = (remaining as usize).min(scratch.len());
        let n = reader
            .read(&mut scratch[..to_read])
            .map_err(|e| format!("Failed to read TAR archive: {e}"))?;
        if n == 0 {
            break;
        }
        remaining -= n as u64;
    }
    Ok(())
}

fn read_tar_entries<R: Read>(mut reader: R) -> Result<ZipPreview, String> {
    const MAX_SCAN_BYTES: u64 = 32 * 1024 * 1024;
    let mut entries = Vec::new();
    let mut total_entries = 0usize;
    let mut truncated = false;
    let mut scanned_bytes = 0u64;
    let mut header = [0u8; 512];

    while read_exact_or_eof(&mut reader, &mut header)? {
        scanned_bytes += 512;
        if header.iter().all(|&b| b == 0) {
            break;
        }

        let name_end = header[..100].iter().position(|&b| b == 0).unwrap_or(100);
        let name_part = String::from_utf8_lossy(&header[..name_end]).into_owned();
        let prefix_end = header[345..500].iter().position(|&b| b == 0).unwrap_or(155);
        let prefix_part = String::from_utf8_lossy(&header[345..345 + prefix_end]).into_owned();
        let full_name = if prefix_part.is_empty() {
            name_part
        } else {
            format!("{prefix_part}/{name_part}")
        };

        let size_str = String::from_utf8_lossy(&header[124..136]);
        let size_clean = size_str.trim_matches(|c: char| c == '\0' || c.is_ascii_whitespace());
        let size = u64::from_str_radix(size_clean, 8).unwrap_or(0);
        let typeflag = header[156];
        let is_dir = typeflag == b'5' || full_name.ends_with('/');

        // Skip PAX/GNU extended metadata pseudo-entries from visible list.
        let is_meta = matches!(typeflag, b'x' | b'g' | b'L' | b'K');
        if !is_meta && !full_name.is_empty() {
            total_entries += 1;
            if entries.len() < MAX_ZIP_PREVIEW_ENTRIES {
                entries.push(ZipEntryInfo {
                    name: full_name,
                    uncompressed_bytes: size,
                    is_dir,
                });
            } else {
                truncated = true;
                break;
            }
        }

        let padded_size = size.div_ceil(512) * 512;
        if scanned_bytes.saturating_add(padded_size) > MAX_SCAN_BYTES {
            truncated = true;
            break;
        }
        skip_stream_bytes(&mut reader, padded_size)?;
        scanned_bytes += padded_size;
    }

    Ok(ZipPreview {
        entries,
        total_entries,
        truncated,
    })
}

fn read_zip_entry_string(archive: &mut ZipArchive<File>, name: &str) -> Option<String> {
    let entry = archive.by_name(name).ok()?;
    let mut buf = Vec::new();
    entry
        .take(MAX_XML_ENTRY_BYTES)
        .read_to_end(&mut buf)
        .ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn truncate_chars(mut s: String, max_chars: usize) -> (String, bool) {
    if s.chars().count() <= max_chars {
        return (s, false);
    }
    if let Some((idx, _)) = s.char_indices().nth(max_chars) {
        s.truncate(idx);
    }
    (s, true)
}

fn push_bounded(out: &mut String, chunk: &str, max_bytes: usize) -> bool {
    let remaining = max_bytes.saturating_sub(out.len());
    if remaining == 0 {
        return true;
    }
    if chunk.len() <= remaining {
        out.push_str(chunk);
        return false;
    }
    let mut end = remaining;
    while end > 0 && !chunk.is_char_boundary(end) {
        end -= 1;
    }
    out.push_str(&chunk[..end]);
    true
}

fn read_zip_entry_string_budget(
    archive: &mut ZipArchive<File>,
    name: &str,
    remaining_budget: &mut u64,
) -> Option<String> {
    if *remaining_budget == 0 {
        return None;
    }
    let limit = MAX_XML_ENTRY_BYTES.min(*remaining_budget);
    let entry = archive.by_name(name).ok()?;
    let mut buf = Vec::new();
    entry.take(limit).read_to_end(&mut buf).ok()?;
    *remaining_budget = remaining_budget.saturating_sub(buf.len() as u64);
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn decode_xml_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            // Bound semicolon scan to 16 bytes so malformed XML cannot trigger O(N^2) scans.
            let window_end = (i + 16).min(bytes.len());
            if let Some(semi_rel) = bytes[i + 1..window_end].iter().position(|&b| b == b';') {
                let semi_pos = i + 1 + semi_rel;
                if let Some(entity) = input.get(i + 1..semi_pos) {
                    let decoded = match entity {
                        "amp" => Some('&'),
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "quot" => Some('"'),
                        "apos" => Some('\''),
                        "nbsp" => Some(' '),
                        _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                            u32::from_str_radix(&entity[2..], 16)
                                .ok()
                                .and_then(char::from_u32)
                        }
                        _ if entity.starts_with('#') => {
                            entity[1..].parse::<u32>().ok().and_then(char::from_u32)
                        }
                        _ => None,
                    };
                    if let Some(ch) = decoded {
                        out.push(ch);
                        i = semi_pos + 1;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn extract_attr<'a>(tag: &'a str, attr: &str) -> Option<&'a str> {
    let bytes = tag.as_bytes();
    let mut search_from = 0;
    while let Some(rel) = tag[search_from..].find(attr) {
        let start = search_from + rel;
        let has_leading_ws = start > 0 && bytes[start - 1].is_ascii_whitespace();
        let after = start + attr.len();
        if has_leading_ws && after + 1 < bytes.len() && bytes[after] == b'=' {
            let quote = bytes[after + 1];
            if quote == b'"' || quote == b'\'' {
                let val_start = after + 2;
                let rest = &tag[val_start..];
                let end = rest.find(quote as char)?;
                return Some(&rest[..end]);
            }
        }
        search_from = after;
    }
    None
}

/// Extracts paragraph-structured text from OOXML (`word/document.xml` or `ppt/slides/slide*.xml`).
fn extract_ooxml_text(xml: &str, text_tag: &str, para_end_tag: &str) -> (String, bool) {
    let mut out = String::new();
    let mut truncated = false;
    let mut pos = 0;
    let bytes = xml.as_bytes();

    while pos < bytes.len() {
        if out.len() >= MAX_DOC_TEXT_CHARS {
            truncated = true;
            break;
        }
        let Some(lt_rel) = xml[pos..].find('<') else {
            break;
        };
        let tag_start = pos + lt_rel;
        let Some(gt_rel) = xml[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + gt_rel;
        let tag_inner = &xml[tag_start + 1..tag_end];
        let tag_name = tag_inner
            .split(|c: char| c.is_ascii_whitespace() || c == '/')
            .next()
            .unwrap_or("");

        if tag_name == text_tag && !tag_inner.ends_with('/') {
            let content_start = tag_end + 1;
            let close_needle = format!("</{text_tag}>");
            if let Some(close_rel) = xml[content_start..].find(&close_needle) {
                let raw = &xml[content_start..content_start + close_rel];
                let decoded = decode_xml_entities(raw);
                if push_bounded(&mut out, &decoded, MAX_DOC_TEXT_CHARS) {
                    truncated = true;
                    break;
                }
                pos = content_start + close_rel + close_needle.len();
                continue;
            } else {
                break;
            }
        } else if tag_inner == para_end_tag {
            if !out.ends_with("\n\n") && !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
            }
        } else if tag_name == "w:tab" || tag_name == "a:tab" {
            out.push('\t');
        } else if tag_name == "w:br" || tag_name == "a:br" || tag_name == "w:cr" {
            out.push('\n');
        }

        pos = tag_end + 1;
    }

    (out.trim().to_string(), truncated)
}

fn read_docx_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open DOCX file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read DOCX archive: {e}"))?;
    let xml = read_zip_entry_string(&mut archive, "word/document.xml")
        .ok_or_else(|| "DOCX file is missing word/document.xml".to_string())?;
    let (text, truncated) = extract_ooxml_text(&xml, "w:t", "/w:p");
    Ok(DocumentPreview {
        format: "docx".to_string(),
        text: Some(text),
        slides: None,
        sheets: None,
        truncated,
        note: None,
    })
}

fn read_odt_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open ODT file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read ODT archive: {e}"))?;
    let xml = read_zip_entry_string(&mut archive, "content.xml")
        .ok_or_else(|| "ODT file is missing content.xml".to_string())?;

    let mut out = String::new();
    let mut truncated = false;
    let mut in_text_body = false;
    let mut pos = 0;

    while pos < xml.len() {
        if out.len() >= MAX_DOC_TEXT_CHARS {
            truncated = true;
            break;
        }
        if let Some(lt_rel) = xml[pos..].find('<') {
            if in_text_body && lt_rel > 0 {
                let text_chunk = &xml[pos..pos + lt_rel];
                out.push_str(&decode_xml_entities(text_chunk));
            }
            let tag_start = pos + lt_rel;
            let Some(gt_rel) = xml[tag_start..].find('>') else {
                break;
            };
            let tag_end = tag_start + gt_rel;
            let tag_inner = &xml[tag_start + 1..tag_end];
            let tag_name = tag_inner
                .split(|c: char| c.is_ascii_whitespace() || c == '/')
                .next()
                .unwrap_or("");

            match tag_name {
                "office:text" => in_text_body = true,
                "/office:text" => in_text_body = false,
                "/text:p" | "/text:h" => {
                    if !out.is_empty() && !out.ends_with('\n') {
                        out.push('\n');
                    }
                }
                "text:tab" if in_text_body => out.push('\t'),
                "text:s" if in_text_body => out.push(' '),
                "text:line-break" if in_text_body => out.push('\n'),
                _ => {}
            }
            pos = tag_end + 1;
        } else {
            break;
        }
    }

    Ok(DocumentPreview {
        format: "odt".to_string(),
        text: Some(out.trim().to_string()),
        slides: None,
        sheets: None,
        truncated,
        note: None,
    })
}

fn read_pptx_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open PPTX file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read PPTX archive: {e}"))?;

    let mut slide_entries: Vec<(usize, String)> = Vec::new();
    for i in 0..archive.len().min(MAX_ARCHIVE_SCAN_ENTRIES) {
        if let Ok(entry) = archive.by_index_raw(i) {
            let name = entry.name();
            if let Some(rest) = name.strip_prefix("ppt/slides/slide") {
                if let Some(num_str) = rest.strip_suffix(".xml") {
                    if let Ok(num) = num_str.parse::<usize>() {
                        slide_entries.push((num, name.to_string()));
                    }
                }
            }
        }
    }
    slide_entries.sort_by_key(|(num, _)| *num);

    let total_slides = slide_entries.len();
    let mut truncated = total_slides > MAX_PPTX_SLIDES;
    let mut slides = Vec::new();
    let mut remaining_budget = MAX_PREVIEW_XML_TOTAL_BYTES;
    let mut output_bytes = 0usize;

    for (num, name) in slide_entries.into_iter().take(MAX_PPTX_SLIDES) {
        if output_bytes >= MAX_PREVIEW_OUTPUT_BYTES {
            truncated = true;
            break;
        }
        if let Some(xml) = read_zip_entry_string_budget(&mut archive, &name, &mut remaining_budget) {
            let (raw_text, text_trunc) = extract_ooxml_text(&xml, "a:t", "/a:p");
            if text_trunc {
                truncated = true;
            }
            let lines: Vec<String> = raw_text
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(str::to_string)
                .collect();
            output_bytes = output_bytes.saturating_add(lines.iter().map(String::len).sum::<usize>());
            slides.push(SlidePreview { index: num, lines });
        }
    }

    let note = if truncated {
        Some(format!("Showing first {MAX_PPTX_SLIDES} of {total_slides} slides"))
    } else {
        None
    };

    Ok(DocumentPreview {
        format: "pptx".to_string(),
        text: None,
        slides: Some(slides),
        sheets: None,
        truncated,
        note,
    })
}

fn parse_xlsx_shared_strings(xml: &str) -> Vec<String> {
    let mut strings = Vec::new();
    let mut pos = 0;
    while let Some(si_rel) = xml[pos..].find("<si") {
        let si_start = pos + si_rel;
        let Some(si_end_rel) = xml[si_start..].find("</si>") else {
            break;
        };
        let si_block = &xml[si_start..si_start + si_end_rel];
        let (text, _) = extract_ooxml_text(si_block, "t", "/si");
        strings.push(text);
        pos = si_start + si_end_rel + 5;
    }
    strings
}

fn parse_xlsx_sheet_names(xml: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut pos = 0;
    while let Some(rel) = xml[pos..].find("<sheet ") {
        let start = pos + rel;
        let Some(end_rel) = xml[start..].find('>') else {
            break;
        };
        let tag = &xml[start..start + end_rel];
        if let Some(name) = extract_attr(tag, "name") {
            names.push(decode_xml_entities(name));
        }
        pos = start + end_rel + 1;
    }
    names
}

fn col_letters_to_index(cell_ref: &str) -> Option<usize> {
    let mut col: usize = 0;
    let mut found = false;
    for b in cell_ref.bytes() {
        if b.is_ascii_alphabetic() {
            found = true;
            col = col
                .saturating_mul(26)
                .saturating_add((b.to_ascii_uppercase() - b'A' + 1) as usize);
        } else {
            break;
        }
    }
    if found && col > 0 {
        Some(col - 1)
    } else {
        None
    }
}

fn parse_xlsx_worksheet(xml: &str, shared: &[String]) -> (Vec<Vec<String>>, bool) {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut truncated = false;
    let mut pos = 0;

    while let Some(row_rel) = xml[pos..].find("<row") {
        if rows.len() >= MAX_XLSX_ROWS {
            truncated = true;
            break;
        }
        let row_start = pos + row_rel;
        let Some(row_end_rel) = xml[row_start..].find("</row>") else {
            break;
        };
        let row_block = &xml[row_start..row_start + row_end_rel];
        let mut cells: Vec<String> = Vec::new();
        let mut c_pos = 0;

        while let Some(c_rel) = row_block[c_pos..].find("<c") {
            let c_start = c_pos + c_rel;
            let next_byte = row_block.as_bytes().get(c_start + 2).copied();
            if next_byte != Some(b' ') && next_byte != Some(b'>') && next_byte != Some(b'/') {
                c_pos = c_start + 2;
                continue;
            }
            let Some(c_tag_end_rel) = row_block[c_start..].find('>') else {
                break;
            };
            let c_tag = &row_block[c_start..c_start + c_tag_end_rel];
            let self_closing = c_tag.ends_with('/');
            let col_idx = extract_attr(c_tag, "r")
                .and_then(col_letters_to_index)
                .unwrap_or(cells.len());

            let (cell_body, next_c_pos) = if self_closing {
                ("", c_start + c_tag_end_rel + 1)
            } else if let Some(close_rel) = row_block[c_start + c_tag_end_rel + 1..].find("</c>") {
                let body_start = c_start + c_tag_end_rel + 1;
                (&row_block[body_start..body_start + close_rel], body_start + close_rel + 4)
            } else {
                break;
            };

            if col_idx < MAX_XLSX_COLS {
                let cell_type = extract_attr(c_tag, "t").unwrap_or("");
                let value = if cell_type == "inlineStr" {
                    extract_ooxml_text(cell_body, "t", "/is").0
                } else if let Some(v_start_rel) = cell_body.find("<v>") {
                    let v_start = v_start_rel + 3;
                    let raw = cell_body[v_start..]
                        .find("</v>")
                        .map(|e| &cell_body[v_start..v_start + e])
                        .unwrap_or("");
                    match cell_type {
                        "s" => {
                            let val = raw
                                .trim()
                                .parse::<usize>()
                                .ok()
                                .and_then(|idx| shared.get(idx))
                                .cloned()
                                .unwrap_or_default();
                            let (capped, was_capped) = truncate_chars(val, MAX_CELL_CHARS);
                            if was_capped {
                                truncated = true;
                            }
                            capped
                        }
                        "b" => if raw.trim() == "1" { "TRUE" } else { "FALSE" }.to_string(),
                        _ => {
                            let (capped, was_capped) =
                                truncate_chars(decode_xml_entities(raw), MAX_CELL_CHARS);
                            if was_capped {
                                truncated = true;
                            }
                            capped
                        }
                    }
                } else {
                    String::new()
                };

                if cells.len() <= col_idx {
                    cells.resize(col_idx + 1, String::new());
                }
                cells[col_idx] = value;
            } else {
                truncated = true;
            }

            c_pos = next_c_pos;
        }

        if cells.iter().any(|c| !c.trim().is_empty()) {
            rows.push(cells);
        }
        pos = row_start + row_end_rel + 6;
    }

    // Normalize row widths so table renders cleanly.
    let max_cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    for row in &mut rows {
        if row.len() < max_cols {
            row.resize(max_cols, String::new());
        }
    }

    (rows, truncated)
}

fn read_xlsx_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open XLSX file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read XLSX archive: {e}"))?;

    let mut remaining_budget = MAX_PREVIEW_XML_TOTAL_BYTES;
    let shared = read_zip_entry_string_budget(&mut archive, "xl/sharedStrings.xml", &mut remaining_budget)
        .map(|xml| parse_xlsx_shared_strings(&xml))
        .unwrap_or_default();
    let sheet_names = read_zip_entry_string_budget(&mut archive, "xl/workbook.xml", &mut remaining_budget)
        .map(|xml| parse_xlsx_sheet_names(&xml))
        .unwrap_or_default();

    let mut sheet_entries: Vec<(usize, String)> = Vec::new();
    for i in 0..archive.len().min(MAX_ARCHIVE_SCAN_ENTRIES) {
        if let Ok(entry) = archive.by_index_raw(i) {
            let name = entry.name();
            if let Some(rest) = name.strip_prefix("xl/worksheets/sheet") {
                if let Some(num_str) = rest.strip_suffix(".xml") {
                    if let Ok(num) = num_str.parse::<usize>() {
                        sheet_entries.push((num, name.to_string()));
                    }
                }
            }
        }
    }
    sheet_entries.sort_by_key(|(num, _)| *num);

    let total_sheets = sheet_entries.len();
    let mut any_truncated = total_sheets > MAX_XLSX_SHEETS;
    let mut sheets = Vec::new();
    let mut output_bytes = 0usize;

    for (idx, (num, entry_name)) in sheet_entries
        .into_iter()
        .take(MAX_XLSX_SHEETS)
        .enumerate()
    {
        if output_bytes >= MAX_PREVIEW_OUTPUT_BYTES {
            any_truncated = true;
            break;
        }
        if let Some(xml) = read_zip_entry_string_budget(&mut archive, &entry_name, &mut remaining_budget) {
            let (rows, trunc) = parse_xlsx_worksheet(&xml, &shared);
            if trunc {
                any_truncated = true;
            }
            output_bytes = output_bytes.saturating_add(
                rows.iter()
                    .flat_map(|r| r.iter())
                    .map(String::len)
                    .sum::<usize>(),
            );
            let display_name = sheet_names
                .get(idx)
                .cloned()
                .unwrap_or_else(|| format!("Sheet {num}"));
            sheets.push(SheetPreview {
                name: display_name,
                rows,
                truncated: trunc,
            });
        }
    }

    let note = if any_truncated {
        Some(format!(
            "Preview capped at {MAX_XLSX_SHEETS} sheets, {MAX_XLSX_ROWS} rows, and {MAX_XLSX_COLS} columns"
        ))
    } else {
        None
    };

    Ok(DocumentPreview {
        format: "xlsx".to_string(),
        text: None,
        slides: None,
        sheets: Some(sheets),
        truncated: any_truncated,
        note,
    })
}

fn read_rtf_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open RTF file: {e}"))?;
    let mut buf = Vec::new();
    file.take(262_144)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read RTF file: {e}"))?;
    let raw = String::from_utf8_lossy(&buf);

    let bytes = raw.as_bytes();
    let mut out = String::new();
    let mut i = 0;
    let mut depth: i32 = 0;
    let mut skip_depth: Option<i32> = None;
    let mut truncated = false;

    while i < bytes.len() {
        if out.len() >= MAX_DOC_TEXT_CHARS {
            truncated = true;
            break;
        }
        let b = bytes[i];
        if b == b'{' {
            depth += 1;
            i += 1;
            continue;
        }
        if b == b'}' {
            if skip_depth == Some(depth) {
                skip_depth = None;
            }
            depth = (depth - 1).max(0);
            i += 1;
            continue;
        }
        if b == b'\r' || b == b'\n' {
            i += 1;
            continue;
        }
        if b == b'\\' {
            i += 1;
            if i >= bytes.len() {
                break;
            }
            let next = bytes[i];
            if next == b'\\' || next == b'{' || next == b'}' {
                if skip_depth.is_none() {
                    out.push(next as char);
                }
                i += 1;
                continue;
            }
            if next == b'*' {
                if skip_depth.is_none() {
                    skip_depth = Some(depth);
                }
                i += 1;
                continue;
            }
            if next == b'\'' {
                if i + 2 < bytes.len()
                    && bytes[i + 1].is_ascii_hexdigit()
                    && bytes[i + 2].is_ascii_hexdigit()
                {
                    if let Some(hex) = raw.get(i + 1..i + 3) {
                        if let Ok(val) = u8::from_str_radix(hex, 16) {
                            if skip_depth.is_none() {
                                out.push(val as char);
                            }
                        }
                    }
                    i += 3;
                } else {
                    i += 1;
                }
                continue;
            }
            if next == b'~' {
                if skip_depth.is_none() {
                    out.push(' ');
                }
                i += 1;
                continue;
            }
            // Control word
            let word_start = i;
            while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
                i += 1;
            }
            let word = &raw[word_start..i];
            // Optional signed numeric parameter
            let num_start = i;
            if i < bytes.len() && (bytes[i] == b'-' || bytes[i].is_ascii_digit()) {
                i += 1;
                while i < bytes.len() && bytes[i].is_ascii_digit() {
                    i += 1;
                }
            }
            let num_str = &raw[num_start..i];
            if i < bytes.len() && bytes[i] == b' ' {
                i += 1;
            }
            match word {
                "fonttbl" | "colortbl" | "stylesheet" | "info" | "pict" | "object" | "header"
                | "footer" | "listtable" | "listoverridetable" => {
                    if skip_depth.is_none() {
                        skip_depth = Some(depth);
                    }
                }
                "par" | "line" if skip_depth.is_none() => out.push('\n'),
                "tab" if skip_depth.is_none() => out.push('\t'),
                "u" if skip_depth.is_none() => {
                    if let Ok(code) = num_str.parse::<i32>() {
                        let u = if code < 0 {
                            (code + 65536) as u32
                        } else {
                            code as u32
                        };
                        if let Some(ch) = char::from_u32(u) {
                            out.push(ch);
                        }
                    }
                    if i < bytes.len() && bytes[i] == b'?' {
                        i += 1;
                    }
                }
                _ => {}
            }
            continue;
        }

        if skip_depth.is_none() {
            let ch = raw[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        } else {
            i += 1;
        }
    }

    Ok(DocumentPreview {
        format: "rtf".to_string(),
        text: Some(out.trim().to_string()),
        slides: None,
        sheets: None,
        truncated,
        note: None,
    })
}

fn read_legacy_office_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open file: {e}"))?;
    let mut buf = Vec::new();
    file.take(524_288)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read file: {e}"))?;

    // Extract readable UTF-16LE runs first (Word .doc stores Unicode body text as UTF-16LE).
    let mut lines: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut i = 0;
    while i + 1 < buf.len() {
        let code = u16::from_le_bytes([buf[i], buf[i + 1]]);
        let ch = char::from_u32(code as u32);
        let printable = matches!(
            ch,
            Some(c) if (c.is_ascii_graphic() || c == ' ' || c == '\t' || (c as u32 >= 0xA0 && !c.is_control()))
        );
        if printable {
            cur.push(ch.unwrap());
        } else {
            let trimmed = cur.trim();
            if trimmed.len() >= 12 && trimmed.chars().any(char::is_alphabetic) {
                lines.push(trimmed.to_string());
            }
            cur.clear();
        }
        i += 2;
    }

    // Fallback to ASCII runs if UTF-16LE yielded little text.
    if lines.len() < 3 {
        let mut ascii_cur = String::new();
        for &b in &buf {
            if (0x20..=0x7E).contains(&b) || b == b'\t' {
                ascii_cur.push(b as char);
            } else {
                let trimmed = ascii_cur.trim();
                if trimmed.len() >= 16 && trimmed.chars().filter(|c| c.is_alphabetic()).count() >= 8
                {
                    lines.push(trimmed.to_string());
                }
                ascii_cur.clear();
            }
        }
    }

    let mut out = String::new();
    let mut truncated = false;
    for line in lines {
        if out.len() + line.len() + 1 > 32_768 {
            truncated = true;
            break;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&line);
    }

    Ok(DocumentPreview {
        format: "legacy_office".to_string(),
        text: Some(out),
        slides: None,
        sheets: None,
        truncated,
        note: Some(
            "Quick text extract from legacy Office format — open in app for full layout"
                .to_string(),
        ),
    })
}

fn strip_xml_tags_to_lines(xml: &str) -> Vec<String> {
    let mut out = String::new();
    let mut pos = 0;
    while pos < xml.len() {
        if let Some(lt_rel) = xml[pos..].find('<') {
            if lt_rel > 0 {
                out.push_str(&decode_xml_entities(&xml[pos..pos + lt_rel]));
            }
            let tag_start = pos + lt_rel;
            let Some(gt_rel) = xml[tag_start..].find('>') else {
                break;
            };
            let tag_end = tag_start + gt_rel;
            let tag_inner = &xml[tag_start + 1..tag_end];
            let tag_name = tag_inner
                .split(|c: char| c.is_ascii_whitespace() || c == '/')
                .next()
                .unwrap_or("");
            if matches!(tag_name, "/text:p" | "/text:h" | "text:line-break") {
                out.push('\n');
            } else if tag_name == "text:s" {
                out.push(' ');
            } else if tag_name == "text:tab" {
                out.push('\t');
            }
            pos = tag_end + 1;
        } else {
            out.push_str(&decode_xml_entities(&xml[pos..]));
            break;
        }
    }
    out.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_string)
        .collect()
}

fn read_ods_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open ODS file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read ODS archive: {e}"))?;
    let xml = read_zip_entry_string(&mut archive, "content.xml")
        .ok_or_else(|| "ODS file is missing content.xml".to_string())?;

    let mut sheets = Vec::new();
    let mut any_truncated = false;
    let mut pos = 0;

    while let Some(tbl_rel) = xml[pos..].find("<table:table ") {
        if sheets.len() >= MAX_XLSX_SHEETS {
            any_truncated = true;
            break;
        }
        let tbl_start = pos + tbl_rel;
        let Some(tag_end_rel) = xml[tbl_start..].find('>') else {
            break;
        };
        let tbl_tag = &xml[tbl_start..tbl_start + tag_end_rel];
        let name = extract_attr(tbl_tag, "table:name")
            .map(decode_xml_entities)
            .unwrap_or_else(|| format!("Sheet {}", sheets.len() + 1));
        let body_start = tbl_start + tag_end_rel + 1;
        let Some(tbl_close_rel) = xml[body_start..].find("</table:table>") else {
            break;
        };
        let tbl_body = &xml[body_start..body_start + tbl_close_rel];

        let mut rows: Vec<Vec<String>> = Vec::new();
        let mut sheet_trunc = false;
        let mut r_pos = 0;
        while let Some(row_rel) = tbl_body[r_pos..].find("<table:table-row") {
            if rows.len() >= MAX_XLSX_ROWS {
                sheet_trunc = true;
                break;
            }
            let row_start = r_pos + row_rel;
            let Some(row_tag_end) = tbl_body[row_start..].find('>') else {
                break;
            };
            if tbl_body[row_start..row_start + row_tag_end].ends_with('/') {
                r_pos = row_start + row_tag_end + 1;
                continue;
            }
            let row_inner_start = row_start + row_tag_end + 1;
            let Some(row_close_rel) = tbl_body[row_inner_start..].find("</table:table-row>") else {
                break;
            };
            let row_block = &tbl_body[row_inner_start..row_inner_start + row_close_rel];

            let mut cells: Vec<String> = Vec::new();
            let mut c_pos = 0;
            while let Some(cell_rel) = row_block[c_pos..].find("<table:table-cell") {
                if cells.len() >= MAX_XLSX_COLS {
                    sheet_trunc = true;
                    break;
                }
                let c_start = c_pos + cell_rel;
                let Some(c_tag_end) = row_block[c_start..].find('>') else {
                    break;
                };
                let c_tag = &row_block[c_start..c_start + c_tag_end];
                let repeated = extract_attr(c_tag, "table:number-columns-repeated")
                    .and_then(|s| s.parse::<usize>().ok())
                    .unwrap_or(1)
                    .min(MAX_XLSX_COLS - cells.len());

                let (text, next_pos) = if c_tag.ends_with('/') {
                    (String::new(), c_start + c_tag_end + 1)
                } else {
                    let inner_start = c_start + c_tag_end + 1;
                    let Some(c_close_rel) = row_block[inner_start..].find("</table:table-cell>")
                    else {
                        break;
                    };
                    let lines = strip_xml_tags_to_lines(&row_block[inner_start..inner_start + c_close_rel]);
                    let (capped, was_capped) = truncate_chars(lines.join(" "), MAX_CELL_CHARS);
                    if was_capped {
                        sheet_trunc = true;
                    }
                    (capped, inner_start + c_close_rel + 19)
                };

                // Skip huge trailing empty repeated cells.
                if text.is_empty() && repeated > 8 {
                    c_pos = next_pos;
                    continue;
                }
                for _ in 0..repeated {
                    if cells.len() >= MAX_XLSX_COLS {
                        break;
                    }
                    cells.push(text.clone());
                }
                c_pos = next_pos;
            }

            if cells.iter().any(|c| !c.trim().is_empty()) {
                rows.push(cells);
            }
            r_pos = row_inner_start + row_close_rel + 18;
        }

        let max_cols = rows.iter().map(Vec::len).max().unwrap_or(0);
        for row in &mut rows {
            if row.len() < max_cols {
                row.resize(max_cols, String::new());
            }
        }
        if sheet_trunc {
            any_truncated = true;
        }
        sheets.push(SheetPreview {
            name,
            rows,
            truncated: sheet_trunc,
        });
        pos = body_start + tbl_close_rel + 14;
    }

    let note = if any_truncated {
        Some(format!(
            "Preview capped at {MAX_XLSX_SHEETS} sheets, {MAX_XLSX_ROWS} rows, and {MAX_XLSX_COLS} columns"
        ))
    } else {
        None
    };

    Ok(DocumentPreview {
        format: "ods".to_string(),
        text: None,
        slides: None,
        sheets: Some(sheets),
        truncated: any_truncated,
        note,
    })
}

fn read_odp_preview(path: &Path) -> Result<DocumentPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open ODP file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Could not read ODP archive: {e}"))?;
    let xml = read_zip_entry_string(&mut archive, "content.xml")
        .ok_or_else(|| "ODP file is missing content.xml".to_string())?;

    let mut slides = Vec::new();
    let mut truncated = false;
    let mut pos = 0;

    while let Some(page_rel) = xml[pos..].find("<draw:page") {
        if slides.len() >= MAX_PPTX_SLIDES {
            truncated = true;
            break;
        }
        let page_start = pos + page_rel;
        let Some(tag_end) = xml[page_start..].find('>') else {
            break;
        };
        let body_start = page_start + tag_end + 1;
        let Some(close_rel) = xml[body_start..].find("</draw:page>") else {
            break;
        };
        let lines = strip_xml_tags_to_lines(&xml[body_start..body_start + close_rel]);
        slides.push(SlidePreview {
            index: slides.len() + 1,
            lines,
        });
        pos = body_start + close_rel + 12;
    }

    let note = if truncated {
        Some(format!("Showing first {MAX_PPTX_SLIDES} slides"))
    } else {
        None
    };

    Ok(DocumentPreview {
        format: "odp".to_string(),
        text: None,
        slides: Some(slides),
        sheets: None,
        truncated,
        note,
    })
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn find_largest_embedded_jpeg(data: &[u8], min_len: usize) -> Option<&[u8]> {
    let mut best: Option<&[u8]> = None;
    let mut i = 0;
    while i + 3 < data.len() {
        if data[i] == 0xFF && data[i + 1] == 0xD8 && data[i + 2] == 0xFF {
            // Find matching EOI (FF D9)
            let mut j = i + 3;
            while j + 1 < data.len() {
                if data[j] == 0xFF && data[j + 1] == 0xD9 {
                    let candidate = &data[i..j + 2];
                    if candidate.len() >= min_len
                        && best.is_none_or(|prev| candidate.len() > prev.len())
                    {
                        best = Some(candidate);
                    }
                    i = j + 2;
                    break;
                }
                j += 1;
            }
            if j + 1 >= data.len() {
                break;
            }
        } else {
            i += 1;
        }
    }
    best
}

fn read_psd_preview(path: &Path) -> Result<EmbeddedImagePreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open PSD file: {e}"))?;
    let mut buf = Vec::new();
    // Image Resources section is near the start of the file; 4 MB cap keeps previews instant.
    file.take(4 * 1024 * 1024)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read PSD file: {e}"))?;

    if buf.len() < 34 || &buf[0..4] != b"8BPS" {
        return Err("Not a valid Photoshop PSD file".to_string());
    }

    let height = u32::from_be_bytes([buf[14], buf[15], buf[16], buf[17]]);
    let width = u32::from_be_bytes([buf[18], buf[19], buf[20], buf[21]]);

    // Skip Color Mode Data section
    let color_len = u32::from_be_bytes([buf[26], buf[27], buf[28], buf[29]]) as usize;
    let res_len_offset = 30usize.saturating_add(color_len);
    if res_len_offset + 4 > buf.len() {
        return Err("PSD thumbnail data is outside preview header".to_string());
    }

    let res_len = u32::from_be_bytes([
        buf[res_len_offset],
        buf[res_len_offset + 1],
        buf[res_len_offset + 2],
        buf[res_len_offset + 3],
    ]) as usize;
    let res_start = res_len_offset + 4;
    let res_end = res_start.saturating_add(res_len).min(buf.len());

    let mut pos = res_start;
    while pos + 12 <= res_end {
        if &buf[pos..pos + 4] != b"8BIM" {
            break;
        }
        let resource_id = u16::from_be_bytes([buf[pos + 4], buf[pos + 5]]);
        let name_len = buf[pos + 6] as usize;
        // Pascal string padded to even total length (including length byte).
        let name_total = if (name_len + 1).is_multiple_of(2) {
            name_len + 1
        } else {
            name_len + 2
        };
        let size_offset = pos + 6 + name_total;
        if size_offset + 4 > res_end {
            break;
        }
        let data_size = u32::from_be_bytes([
            buf[size_offset],
            buf[size_offset + 1],
            buf[size_offset + 2],
            buf[size_offset + 3],
        ]) as usize;
        let data_start = size_offset + 4;
        let data_end = data_start.saturating_add(data_size).min(res_end);

        // 1036 (Photoshop 5+ RGB JPEG) or 1033 (Photoshop 4 BGR JPEG)
        if (resource_id == 1036 || resource_id == 1033) && data_start + 28 < data_end {
            let jpeg_bytes = &buf[data_start + 28..data_end];
            if jpeg_bytes.len() > 4 && jpeg_bytes[0] == 0xFF && jpeg_bytes[1] == 0xD8 {
                let data_url = format!("data:image/jpeg;base64,{}", base64_encode(jpeg_bytes));
                return Ok(EmbeddedImagePreview {
                    data_url,
                    width: Some(width),
                    height: Some(height),
                    note: Some(format!("Photoshop embedded preview · {width} × {height}")),
                });
            }
        }

        let padded_data = if data_size.is_multiple_of(2) {
            data_size
        } else {
            data_size + 1
        };
        pos = data_start.saturating_add(padded_data);
    }

    Err("No embedded thumbnail found in this PSD file".to_string())
}

fn read_raw_camera_preview(path: &Path) -> Result<EmbeddedImagePreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open RAW file: {e}"))?;
    let mut buf = Vec::new();
    file.take(4 * 1024 * 1024)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read RAW file: {e}"))?;

    let jpeg = find_largest_embedded_jpeg(&buf, 4096)
        .ok_or_else(|| "No embedded JPEG preview found in this RAW file".to_string())?;
    let data_url = format!("data:image/jpeg;base64,{}", base64_encode(jpeg));
    Ok(EmbeddedImagePreview {
        data_url,
        width: None,
        height: None,
        note: Some("Embedded camera preview".to_string()),
    })
}

/// Extracts an embedded JPEG preview from PSD or Camera RAW (CR2, NEF, ARW, DNG) files.
pub fn read_embedded_image_preview(path: &Path) -> Result<EmbeddedImagePreview, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "psd" => read_psd_preview(path),
        "cr2" | "nef" | "arw" | "dng" => read_raw_camera_preview(path),
        _ => Err(format!("Unsupported embedded preview format: .{ext}")),
    }
}

/// Extracts a fast, local-only preview for Office documents (DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, DOC/XLS/PPT).
pub fn read_document_preview(path: &Path) -> Result<DocumentPreview, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "docx" => read_docx_preview(path),
        "xlsx" => read_xlsx_preview(path),
        "pptx" => read_pptx_preview(path),
        "odt" => read_odt_preview(path),
        "ods" => read_ods_preview(path),
        "odp" => read_odp_preview(path),
        "rtf" => read_rtf_preview(path),
        "doc" | "xls" | "ppt" => read_legacy_office_preview(path),
        _ => Err(format!("Unsupported document preview format: .{ext}")),
    }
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

    #[test]
    fn docx_preview_extracts_paragraphs_and_entities() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("sample.docx");
        {
            let file = fs::File::create(&path).expect("create docx");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("word/document.xml", SimpleFileOptions::default())
                .expect("start xml");
            writer
                .write_all(
                    br#"<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Second line</w:t></w:r></w:p></w:body></w:document>"#,
                )
                .expect("write xml");
            writer.finish().expect("finish docx");
        }
        let preview = read_document_preview(&path).expect("docx preview");
        assert_eq!(preview.format, "docx");
        assert_eq!(preview.text.as_deref(), Some("Hello & welcome\nSecond line"));
    }

    #[test]
    fn xlsx_preview_extracts_sheets_and_shared_strings() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("budget.xlsx");
        {
            let file = fs::File::create(&path).expect("create xlsx");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("xl/workbook.xml", SimpleFileOptions::default())
                .expect("workbook");
            writer
                .write_all(br#"<workbook><sheets><sheet name="Summary" sheetId="1"/></sheets></workbook>"#)
                .expect("write wb");
            writer
                .start_file("xl/sharedStrings.xml", SimpleFileOptions::default())
                .expect("shared");
            writer
                .write_all(br#"<sst><si><t>Item</t></si><si><t>Cost</t></si></sst>"#)
                .expect("write ss");
            writer
                .start_file("xl/worksheets/sheet1.xml", SimpleFileOptions::default())
                .expect("sheet1");
            writer
                .write_all(
                    br#"<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Coffee</t></is></c><c r="B2"><v>4.50</v></c></row></sheetData></worksheet>"#,
                )
                .expect("write s1");
            writer.finish().expect("finish xlsx");
        }
        let preview = read_document_preview(&path).expect("xlsx preview");
        assert_eq!(preview.format, "xlsx");
        let sheets = preview.sheets.expect("sheets");
        assert_eq!(sheets.len(), 1);
        assert_eq!(sheets[0].name, "Summary");
        assert_eq!(
            sheets[0].rows,
            vec![
                vec!["Item".to_string(), "Cost".to_string()],
                vec!["Coffee".to_string(), "4.50".to_string()],
            ]
        );
    }

    #[test]
    fn pptx_preview_extracts_ordered_slides() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("deck.pptx");
        {
            let file = fs::File::create(&path).expect("create pptx");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("ppt/slides/slide2.xml", SimpleFileOptions::default())
                .expect("slide2");
            writer
                .write_all(br#"<p:sld><a:p><a:r><a:t>Agenda</a:t></a:r></a:p></p:sld>"#)
                .expect("write s2");
            writer
                .start_file("ppt/slides/slide1.xml", SimpleFileOptions::default())
                .expect("slide1");
            writer
                .write_all(br#"<p:sld><a:p><a:r><a:t>Title Slide</a:t></a:r></a:p></p:sld>"#)
                .expect("write s1");
            writer.finish().expect("finish pptx");
        }
        let preview = read_document_preview(&path).expect("pptx preview");
        assert_eq!(preview.format, "pptx");
        let slides = preview.slides.expect("slides");
        assert_eq!(slides.len(), 2);
        assert_eq!(slides[0].index, 1);
        assert_eq!(slides[0].lines, vec!["Title Slide"]);
        assert_eq!(slides[1].index, 2);
        assert_eq!(slides[1].lines, vec!["Agenda"]);
    }

    #[test]
    fn rtf_preview_strips_control_words() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("note.rtf");
        fs::write(
            &path,
            br"{\rtf1\ansi{\fonttbl\f0 Arial;}Hello world!\par Second line.}",
        )
        .expect("write rtf");
        let preview = read_document_preview(&path).expect("rtf preview");
        assert_eq!(preview.format, "rtf");
        assert_eq!(preview.text.as_deref(), Some("Hello world!\nSecond line."));
    }

    #[test]
    fn ods_and_odp_previews_extract_sheets_and_slides() {
        let dir = TempDir::new().expect("temp dir");
        let ods_path = dir.path().join("sheet.ods");
        {
            let file = fs::File::create(&ods_path).expect("create ods");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("content.xml", SimpleFileOptions::default())
                .expect("ods xml");
            writer
                .write_all(
                    br#"<office:document-content><table:table table:name="Costs"><table:table-row><table:table-cell><text:p>Item</text:p></table:table-cell><table:table-cell><text:p>Price</text:p></table:table-cell></table:table-row></table:table></office:document-content>"#,
                )
                .expect("write ods");
            writer.finish().expect("finish ods");
        }
        let ods = read_document_preview(&ods_path).expect("ods preview");
        let sheets = ods.sheets.expect("sheets");
        assert_eq!(sheets[0].name, "Costs");
        assert_eq!(sheets[0].rows, vec![vec!["Item".to_string(), "Price".to_string()]]);

        let odp_path = dir.path().join("deck.odp");
        {
            let file = fs::File::create(&odp_path).expect("create odp");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("content.xml", SimpleFileOptions::default())
                .expect("odp xml");
            writer
                .write_all(
                    br#"<office:document-content><draw:page draw:name="page1"><text:p>Welcome</text:p></draw:page></office:document-content>"#,
                )
                .expect("write odp");
            writer.finish().expect("finish odp");
        }
        let odp = read_document_preview(&odp_path).expect("odp preview");
        let slides = odp.slides.expect("slides");
        assert_eq!(slides.len(), 1);
        assert_eq!(slides[0].lines, vec!["Welcome"]);
    }

    #[test]
    fn tar_and_tgz_preview_lists_entries() {
        let dir = TempDir::new().expect("temp dir");
        let tar_path = dir.path().join("bundle.tar");
        let mut header = [0u8; 512];
        header[..9].copy_from_slice(b"hello.txt");
        header[124..135].copy_from_slice(b"00000000005");
        header[156] = b'0';
        let mut payload = [0u8; 512];
        payload[..5].copy_from_slice(b"world");
        let mut tar_bytes = Vec::new();
        tar_bytes.extend_from_slice(&header);
        tar_bytes.extend_from_slice(&payload);
        tar_bytes.extend_from_slice(&[0u8; 1024]);
        fs::write(&tar_path, &tar_bytes).expect("write tar");

        let preview = read_zip_preview(&tar_path).expect("tar preview");
        assert_eq!(preview.total_entries, 1);
        assert_eq!(preview.entries[0].name, "hello.txt");
        assert_eq!(preview.entries[0].uncompressed_bytes, 5);
    }

    #[test]
    fn psd_preview_extracts_embedded_jpeg_and_dimensions() {
        let dir = TempDir::new().expect("temp dir");
        let psd_path = dir.path().join("poster.psd");
        let mut psd = Vec::new();
        psd.extend_from_slice(b"8BPS");
        psd.extend_from_slice(&1u16.to_be_bytes()); // version
        psd.extend_from_slice(&[0u8; 6]); // reserved
        psd.extend_from_slice(&3u16.to_be_bytes()); // channels
        psd.extend_from_slice(&1080u32.to_be_bytes()); // height
        psd.extend_from_slice(&1920u32.to_be_bytes()); // width
        psd.extend_from_slice(&8u16.to_be_bytes()); // depth
        psd.extend_from_slice(&3u16.to_be_bytes()); // RGB
        psd.extend_from_slice(&0u32.to_be_bytes()); // color mode len = 0

        let fake_jpeg = [0xFFu8, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0xFF, 0xD9];
        let mut res_block = Vec::new();
        res_block.extend_from_slice(b"8BIM");
        res_block.extend_from_slice(&1036u16.to_be_bytes());
        res_block.extend_from_slice(&[0u8, 0u8]); // empty pascal name padded
        res_block.extend_from_slice(&((28 + fake_jpeg.len()) as u32).to_be_bytes());
        res_block.extend_from_slice(&[0u8; 28]); // thumbnail header
        res_block.extend_from_slice(&fake_jpeg);

        psd.extend_from_slice(&(res_block.len() as u32).to_be_bytes());
        psd.extend_from_slice(&res_block);
        fs::write(&psd_path, &psd).expect("write psd");

        let preview = read_embedded_image_preview(&psd_path).expect("psd preview");
        assert_eq!(preview.width, Some(1920));
        assert_eq!(preview.height, Some(1080));
        assert!(preview.data_url.starts_with("data:image/jpeg;base64,"));
    }

    #[test]
    fn rtf_preview_handles_malformed_multibyte_hex_escape_without_panic() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("bad.rtf");
        // Previously panicked slicing across the replacement char boundary.
        fs::write(&path, b"{\\rtf1\\'a\xC3\xA9hello}").expect("write bad rtf");
        let res = read_document_preview(&path);
        assert!(res.is_ok());
    }

    #[test]
    fn xlsx_preview_caps_shared_string_expansion() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("wide.xlsx");
        let big = "A".repeat(4000);
        {
            let file = fs::File::create(&path).expect("create xlsx");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("xl/workbook.xml", SimpleFileOptions::default())
                .expect("wb");
            writer
                .write_all(br#"<workbook><sheets><sheet name="Big" sheetId="1"/></sheets></workbook>"#)
                .expect("write wb");
            writer
                .start_file("xl/sharedStrings.xml", SimpleFileOptions::default())
                .expect("ss");
            writer
                .write_all(format!(r#"<sst><si><t>{big}</t></si></sst>"#).as_bytes())
                .expect("write ss");
            writer
                .start_file("xl/worksheets/sheet1.xml", SimpleFileOptions::default())
                .expect("s1");
            writer
                .write_all(
                    br#"<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>"#,
                )
                .expect("write s1");
            writer.finish().expect("finish");
        }
        let preview = read_document_preview(&path).expect("xlsx preview");
        let sheets = preview.sheets.expect("sheets");
        assert!(sheets[0].rows[0][0].len() <= MAX_CELL_CHARS);
        assert!(preview.truncated);
    }
}
