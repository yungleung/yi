//! Source-order wikilink target scanning for the workspace index.
//!
//! Example: `[[Alpha|name]]` returns target `"Alpha"`; `![[Image]]`, an escaped
//! link, and `[[Code]]` inside a code span return nothing.
//!
//! May import: nothing beyond its own helpers. Upholds: a target is the trimmed
//! text before the first `|` of a valid, unescaped wikilink.

pub(super) fn wikilink_targets(source: &str) -> Vec<String> {
    let bytes = source.as_bytes();
    let mut targets = Vec::new();
    let mut index = 0;
    let mut fence: Option<usize> = None;
    let mut line_start = 0;

    while index < bytes.len() {
        if index == line_start {
            let line_end = source[index..]
                .find('\n')
                .map_or(bytes.len(), |offset| index + offset);
            let line = &source[index..line_end];
            if let Some(marker) = fence {
                if fence_marker(line).is_some_and(|run| run >= marker) {
                    fence = None;
                }
                index = (line_end + 1).min(bytes.len());
                line_start = index;
                continue;
            }
            if let Some(run) = fence_marker(line) {
                fence = Some(run);
                index = (line_end + 1).min(bytes.len());
                line_start = index;
                continue;
            }
        }

        if bytes[index] == b'`' {
            index = skip_inline_code(bytes, index);
            continue;
        }
        if bytes[index] == b'\\' {
            index = (index + 2).min(bytes.len());
            continue;
        }
        if bytes[index..].starts_with(b"![[") {
            index += 3;
            continue;
        }
        if bytes[index..].starts_with(b"[[") {
            match scan_wikilink(source, index + 2) {
                Some((inner, next)) => {
                    let target = inner.split('|').next().unwrap_or_default().trim();
                    if !target.is_empty() {
                        targets.push(target.to_string());
                    }
                    index = next;
                }
                None => index += 2,
            }
            continue;
        }
        if bytes[index] == b'\n' {
            line_start = index + 1;
        }
        index += 1;
    }
    targets
}

/// The length of a line's fence marker, when the line opens or closes a fence.
///
/// Example: `fence_marker("```md")` returns `Some(3)`; `fence_marker("text")`
/// returns `None`.
fn fence_marker(line: &str) -> Option<usize> {
    let trimmed = line.trim_start();
    let marker = trimmed.as_bytes().first().copied()?;
    if marker != b'`' && marker != b'~' {
        return None;
    }
    let run = trimmed.bytes().take_while(|&byte| byte == marker).count();
    if run < 3 || trimmed[run..].contains(marker as char) {
        return None;
    }
    Some(run)
}

/// The index after an inline code span, or after the opening run when none closes it.
///
/// Example: skipping `` `[[Inline]]` `` lands after the closing backtick, so the
/// wikilink inside is never seen.
fn skip_inline_code(bytes: &[u8], start: usize) -> usize {
    let mut run = 0;
    while start + run < bytes.len() && bytes[start + run] == b'`' {
        run += 1;
    }
    let mut index = start + run;
    while index < bytes.len() {
        match bytes[index] {
            b'\n' => return start + run,
            b'\\' => index = (index + 2).min(bytes.len()),
            b'`' => {
                let mut count = 0;
                let mut cursor = index;
                while cursor < bytes.len() && bytes[cursor] == b'`' {
                    count += 1;
                    cursor += 1;
                }
                if count == run {
                    return cursor;
                }
                index = cursor;
            }
            _ => index += 1,
        }
    }
    start + run
}

/// The inner text and end index of a `[[…]]` opened at `start`, or `None`.
///
/// Example: `scan_wikilink("[[Alpha|name]] rest", 2)` returns
/// `Some(("Alpha|name", 13))`; a nested `[` or a newline before `]]` is refused.
fn scan_wikilink(source: &str, start: usize) -> Option<(String, usize)> {
    let bytes = source.as_bytes();
    let mut index = start;
    while index + 1 < bytes.len() {
        match bytes[index] {
            b']' if bytes[index + 1] == b']' => {
                return Some((source[start..index].to_string(), index + 2));
            }
            b'[' | b'\n' => return None,
            _ => index += 1,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aliases_take_the_target_before_the_pipe() {
        assert_eq!(
            wikilink_targets("[[Alpha|Shown name]] and [[Beta]]"),
            vec!["Alpha", "Beta"]
        );
    }

    #[test]
    fn escaped_images_inline_code_and_fences_are_not_links() {
        let source = concat!(
            "![[Image]] \\[[Escaped]] `[[Inline]]`\n\n",
            "```md\n[[Fenced]]\n```\n\n",
            "[[Real]]\n"
        );
        assert_eq!(wikilink_targets(source), vec!["Real"]);
    }

    #[test]
    fn an_empty_or_broken_link_is_ignored() {
        assert_eq!(
            wikilink_targets("[[  ]] [[one\ntwo]] [[[bad]]"),
            Vec::<String>::new()
        );
    }
}
