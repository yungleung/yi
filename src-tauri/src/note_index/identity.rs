//! Bounded frontmatter identity and first-heading extraction.
//!
//! Example: `id: 001234` with `title: "A: quoted title"` returns
//! `("001234", "A: quoted title")`; a note with neither falls back to its first
//! heading and then its filename stem.
//!
//! May import: std paths. Upholds: identity is read without building a Markdown
//! AST, and quoted titles keep their punctuation.

use std::path::Path;

pub(super) fn note_identity(source: &str, path: &Path) -> (String, String) {
    let stem = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();

    let mut id = None;
    let mut title = None;
    for (key, value) in frontmatter_fields(source) {
        match key.as_str() {
            "id" if id.is_none() => id = Some(value),
            "title" if title.is_none() => title = Some(value),
            _ => {}
        }
    }

    let target = id.unwrap_or_else(|| stem.clone());
    let title = title
        .or_else(|| first_heading(source))
        .unwrap_or_else(|| stem.clone());
    (target, title)
}

/// Key/value pairs from an opening `---` frontmatter block, or empty when absent.
fn frontmatter_fields(source: &str) -> Vec<(String, String)> {
    let mut lines = source.lines();
    if lines.next().map(str::trim) != Some("---") {
        return Vec::new();
    }
    let mut fields = Vec::new();
    for line in lines {
        let line = line.trim();
        if line == "---" {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            fields.push((key.trim().to_string(), clean_value(value)));
        }
    }
    fields
}

/// A frontmatter value with its quotes removed, or a comment stripped when bare.
///
/// Example: `clean_value("\"A: quoted title\"")` returns `A: quoted title`;
/// `clean_value("001 # ordinal")` returns `001`.
fn clean_value(raw: &str) -> String {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 {
        let first = bytes[0];
        let last = bytes[bytes.len() - 1];
        if (first == b'"' && last == b'"') || (first == b'\'' && last == b'\'') {
            return trimmed[1..trimmed.len() - 1].to_string();
        }
    }
    strip_comment(trimmed).trim().to_string()
}

/// The value before a `#` that begins a comment: at the start or after whitespace.
fn strip_comment(value: &str) -> &str {
    let bytes = value.as_bytes();
    for (index, &byte) in bytes.iter().enumerate() {
        if byte == b'#' && (index == 0 || bytes[index - 1].is_ascii_whitespace()) {
            return &value[..index];
        }
    }
    value
}

/// The first ATX heading's text, when the note has one.
fn first_heading(source: &str) -> Option<String> {
    for line in source.lines() {
        let trimmed = line.trim_start();
        let level = trimmed.bytes().take_while(|&byte| byte == b'#').count();
        if level == 0 || level > 6 {
            continue;
        }
        let rest = &trimmed[level..];
        if rest.is_empty() || rest.starts_with(' ') || rest.starts_with('\t') {
            return Some(rest.trim().to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_identity_keeps_leading_zeroes_and_quoted_titles() {
        let source = "---\nid: 001234\ntitle: \"A: quoted title\"\n---\n\n# Ignored\n";
        assert_eq!(
            note_identity(source, std::path::Path::new("/notes/fallback.md")),
            ("001234".to_string(), "A: quoted title".to_string())
        );
    }

    #[test]
    fn identity_falls_back_to_heading_then_file_stem() {
        assert_eq!(
            note_identity("# Heading\n", std::path::Path::new("/notes/file.md")),
            ("file".to_string(), "Heading".to_string())
        );
        assert_eq!(
            note_identity("Body\n", std::path::Path::new("/notes/file.md")),
            ("file".to_string(), "file".to_string())
        );
    }
}
