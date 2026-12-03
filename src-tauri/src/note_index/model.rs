//! Serialized note-source records returned by the workspace index.
//!
//! Example: a note `a.md` with `id: 001` returns target `"001"` and its title.
//!
//! May import: serde. Upholds: the frontend receives only the compact source facts it needs.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WorkspaceNoteSource {
    pub path: String,
    pub target: String,
    pub title: String,
    pub outgoing: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WorkspaceNoteSnapshot {
    pub notes: Vec<WorkspaceNoteSource>,
    pub skipped: usize,
}
