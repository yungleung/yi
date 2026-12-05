//! Workspace note-source indexing for links and the network graph.
//!
//! Example: `read_workspace_note_sources(workspace)` returns compact note records
//! without parsing citations or building Markdown ASTs.
//!
//! May import: std paths and the focused index modules. Upholds: disk traversal is
//! read-only and every skipped file is counted.

mod identity;
mod model;
mod scan;
mod wikilinks;

pub use model::WorkspaceNoteSnapshot;

#[tauri::command]
pub fn read_workspace_note_sources(workspace: String) -> Result<WorkspaceNoteSnapshot, String> {
    scan::read_workspace_note_sources(workspace)
}
