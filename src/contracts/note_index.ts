/**
 * Neutral contracts for the workspace note index and its graph/link products.
 *
 * Example: `WorkspaceNoteSource` names a Rust snapshot record, while
 * `WorkspaceGraph` carries resolved nodes, raw-target edges, and counts.
 *
 * May import: nothing. Upholds: services and UI share these shapes without
 * importing one another's implementation.
 */

/** One note's compact source facts as the Rust index returns them. */
export interface WorkspaceNoteSource {
  readonly path: string;
  readonly target: string;
  readonly title: string;
  readonly outgoing: readonly string[];
}

/** The complete Rust workspace snapshot, including unreadable-file count. */
export interface WorkspaceNoteSnapshot {
  readonly notes: readonly WorkspaceNoteSource[];
  readonly skipped: number;
}

/** One resolved note in the whole-workspace graph. */
export interface WorkspaceGraphNode {
  readonly id: string;
  readonly target: string;
  readonly title: string;
  readonly incoming: number;
  readonly outgoing: number;
}

/** One resolved direct wikilink edge, keeping the target spelling the source used. */
export interface WorkspaceGraphEdge {
  readonly source: string;
  readonly target: string;
  readonly rawTarget: string;
}

/** The resolved graph derived from a workspace snapshot. */
export interface WorkspaceGraph {
  readonly nodes: readonly WorkspaceGraphNode[];
  readonly edges: readonly WorkspaceGraphEdge[];
  readonly skipped: number;
  readonly currentId: string | null;
}

/** The current note's live, authoritative facts. */
export interface CurrentNoteSource {
  readonly path: string | null;
  readonly title: string;
  readonly outgoing: readonly string[];
}

/** The outgoing, incoming, and unresolved links shown in the right sidebar. */
export interface CurrentNoteLinks {
  readonly outgoing: readonly { target: string; title: string; path: string }[];
  readonly incoming: readonly { target: string; title: string; path: string }[];
  readonly unresolved: readonly string[];
}
