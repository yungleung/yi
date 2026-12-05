//! Cross-platform recursive walk that turns workspace files into note records.
//!
//! Example: a visible `note.md` with `id: 001` becomes one record, while a file
//! that cannot be read is skipped and counted.
//!
//! May import: std filesystem, the shared markdown-name rule, and the focused
//! identity and wikilink scanners. Upholds: traversal is read-only, hidden
//! entries and directory symlinks are never followed, and every note is read once.

use std::fs;
use std::path::{Path, PathBuf};

use super::identity::note_identity;
use super::model::{WorkspaceNoteSnapshot, WorkspaceNoteSource};
use super::wikilinks::wikilink_targets;
use crate::files::is_markdown;

pub(super) fn read_workspace_note_sources(
    workspace: String,
) -> Result<WorkspaceNoteSnapshot, String> {
    let root = PathBuf::from(&workspace);
    if !root.is_dir() {
        return Err(crate::i18n::now(
            "files.notAFolder",
            &[("path", &workspace)],
        ));
    }
    let mut notes = Vec::new();
    let mut skipped = 0usize;
    walk(&root, &mut notes, &mut skipped)
        .map_err(|error| crate::i18n::path_error("files.readFailed", root.display(), error))?;
    notes.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(WorkspaceNoteSnapshot { notes, skipped })
}

/// Recursively reads visible files below `folder`, skipping what cannot be read.
fn walk(
    folder: &Path,
    notes: &mut Vec<WorkspaceNoteSource>,
    skipped: &mut usize,
) -> std::io::Result<()> {
    let mut entries = fs::read_dir(folder)?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .collect::<Vec<_>>();
    entries.sort();
    for path in entries {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        if name.starts_with('.') {
            continue;
        }
        let metadata = fs::symlink_metadata(&path)?;
        if metadata.file_type().is_symlink() {
            continue;
        }
        if metadata.is_dir() {
            walk(&path, notes, skipped)?;
        } else if metadata.is_file() && is_markdown(&name) {
            match fs::read_to_string(&path) {
                Ok(source) => {
                    let (target, title) = note_identity(&source, &path);
                    notes.push(WorkspaceNoteSource {
                        path: path.to_string_lossy().into_owned(),
                        target,
                        title,
                        outgoing: wikilink_targets(&source),
                    });
                }
                Err(_) => *skipped += 1,
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static NEXT_DIRECTORY: AtomicU32 = AtomicU32::new(0);

    fn temp_dir() -> std::path::PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let ordinal = NEXT_DIRECTORY.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yi-note-index-{stamp}-{ordinal}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn scans_visible_markdown_and_reports_skipped_files() {
        let dir = temp_dir();
        fs::create_dir(dir.join("nested")).unwrap();
        fs::write(
            dir.join("nested/note.md"),
            "---\nid: 001\ntitle: Indexed\n---\n\n[[Other]]\n",
        )
        .unwrap();
        fs::write(dir.join(".hidden.md"), "[[Hidden]]").unwrap();
        fs::write(dir.join("not-markdown.txt"), "[[Text]]").unwrap();
        fs::write(dir.join("bad.md"), [0xff, 0xfe]).unwrap();

        let snapshot = read_workspace_note_sources(dir.to_string_lossy().into_owned()).unwrap();

        assert_eq!(snapshot.skipped, 1);
        assert_eq!(snapshot.notes.len(), 1);
        assert_eq!(snapshot.notes[0].target, "001");
        assert_eq!(snapshot.notes[0].title, "Indexed");
        assert_eq!(snapshot.notes[0].outgoing, vec!["Other"]);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_directory_symlinks() {
        use std::os::unix::fs::symlink;

        let dir = temp_dir();
        let outside = temp_dir();
        fs::write(outside.join("outside.md"), "# Outside\n").unwrap();
        symlink(&outside, dir.join("linked")).unwrap();

        let snapshot = read_workspace_note_sources(dir.to_string_lossy().into_owned()).unwrap();
        assert!(snapshot.notes.is_empty());
    }
}
