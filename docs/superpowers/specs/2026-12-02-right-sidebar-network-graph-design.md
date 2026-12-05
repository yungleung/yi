# Right sidebar, note links, citations, and workspace graph

## Goal

Add a right-side information surface for the current note and a whole-workspace
wikilink graph.

The right sidebar has two views:

- **Wikilinks**: outgoing, incoming, and unresolved links for the current note.
- **Citations**: only the bibliography works cited by the current note, formatted
  in the configured CSL style.

The graph is separate from the sidebar. A status-bar button always opens a large
standalone overlay containing the whole workspace graph, with the current note
emphasized.

## Non-goals

- Editing links, citations, or notes from these surfaces.
- Citation edges in the graph. The graph shows resolved wikilinks only.
- Persisting right-sidebar or graph state between runs.
- Replacing the existing left Workspace/Contents sidebar.
- Parsing every workspace file through the full remark pipeline.

## Architecture

### Rust workspace inventory

Add a `note_index` backend capability under `src-tauri/src/note_index/`.

Its public command is:

```text
read_workspace_note_sources(workspace: String) -> WorkspaceNoteSnapshot
```

The returned snapshot is:

```text
WorkspaceNoteSnapshot {
  notes: WorkspaceNoteSource[],
  skipped: number,
}
```

Each note is:

```text
WorkspaceNoteSource {
  path: string,
  target: string,
  title: string,
  outgoing: string[],
}
```

`path` is the absolute note path. `target` is the frontmatter `id` when the note
has one, otherwise the filename stem. `title` is the frontmatter title, heading 1,
or filename stem, in that order. `outgoing` contains the raw target of every
syntactically valid wikilink in source order, including duplicates; TypeScript
owns deduplication.

Rust reads each Markdown file once. It uses platform-neutral `Path` and `PathBuf`
operations and the same hidden-entry/Markdown rules as the workspace tree. It does
not follow directory symlinks. A file that cannot be read is skipped and counted,
not allowed to fail the complete scan.

The Rust scanner is a bounded lexical scanner, not a Markdown AST parser. It:

- recognizes `[[target]]` and `[[target|label]]`, returning the trimmed target;
- ignores `![[target]]`, escaped links, empty targets, newlines, and nested `[[`;
- ignores links inside fenced code blocks and inline code spans;
- extracts only the identity fields needed by this capability.

The scanner rules are covered by shared fixtures that exercise aliases, duplicate
targets, escaped examples, code spans, fenced blocks, frontmatter IDs with leading
zeros, quoted titles, and first-heading fallbacks.

### TypeScript note-index service

Add:

- `src/api/note_index.ts` for the Tauri command.
- `src/contracts/note_index.ts` for neutral snapshot types.
- `src/services/note_index/` with `index.ts` as the public entrypoint and focused
  sibling modules for graph rules and current-note extraction.

The service reads one workspace snapshot lazily on first use and keeps it cached.
It resolves each raw target with the same filename/frontmatter-id rules as
`documentManager.resolve`, then derives:

```text
WorkspaceGraph {
  nodes: {
    id,       // note path
    target,   // filename stem or frontmatter id
    title,
    incoming,
    outgoing,
  }[],
  edges: {
    source,   // source note path
    target,   // target note path
    rawTarget // target as written or resolved to in the source
  }[],
}
```

Edges are unique source/target pairs. Self-links are retained because they still
contribute to the note's link counts. Cycles require no special treatment.

The service replaces the current note's disk record with the live editor text.
Therefore unsaved outgoing links immediately affect:

- the Outgoing and Unresolved groups;
- the current note's citation list;
- links from the current note in the graph;
- incoming counts on other graph nodes.

Incoming links from other notes continue to use the workspace snapshot, because
their unsaved state is not available to the current window.

### Refresh lifecycle

Add one local typed fact, `note_index_changed`, emitted after:

- a workspace snapshot is invalidated;
- a new snapshot is loaded;
- current-note link or citation facts change after a committed document edit.

The document catalogue announces a local `document_catalogue_changed` fact when
it is invalidated by file creation, rename, move, delete, save, or workspace
change. The note-index service listens to that fact and invalidates its cache.

This keeps `documentManager` independent of the note-index consumer while ensuring
all file-changing paths use one invalidation signal.

## UI

### Right sidebar

`ContentShell` lays out:

```text
left sidebar | left resize handle | editor | right panel
```

The right panel is 20rem wide while open and takes no space when collapsed.

The right group of the status bar contains three adjacent buttons:

- Wikilinks
- Citations
- Network graph

The first two use the existing compact status-bar button style, with accessible
labels and hover tooltips. Clicking an inactive button opens that right-sidebar
view. Clicking the active button closes the panel. Clicking the other button
switches views. The active button uses `aria-pressed="true"` and the daisyUI
active state.

The shell and both views live under `src/ui/right_sidebar/`. The shell owns which
view is loaded and whether the panel is expanded. Wikilinks and Citations are
separate `RightSidebarView` implementations; only the selected view is mounted.
The panel has its own compact header with the current view's title and a close
button, so closing it does not depend on finding the original status-bar control.
The shell announces each state change as the local `right_sidebar_changed` fact:

```text
RightSidebarState {
  view: "wikilinks" | "citations" | null,
  visible: boolean,
}
```

The status-bar controls read that fact for their active and pressed states.

### Wikilinks view

Render three collapsible sections using the existing `SidebarSection`:

- **Outgoing**
- **Incoming**
- **Unresolved**

Resolved rows show note titles. Clicking one opens its path through
`documentSession.openPath`. The sidebar remains open and refreshes around the
new current note. Unresolved rows show their raw targets and do not navigate.

Each section has a concise empty state.

### Citations view

The current note's citation nodes are parsed once through the existing remark
pipeline. TypeScript extracts citation keys and asks the bibliography manager to
format the unique cited works with the configured CSL style.

The panel shows a compact reference list in the style's ordering. It never lists
uncited library entries. Empty and unavailable states distinguish:

- no citations in this note;
- no bibliography configured or loaded;
- cited keys missing from the bibliography.

### Graph overlay

The third status-bar button opens the whole-workspace graph.

The button always opens the graph overlay; it does not toggle the overlay closed.
The overlay follows the existing floating-surface conventions and uses a large
centered panel, approximately `90vw` by `88vh`.

The overlay contains:

- a title and close button;
- loading, empty, and retry states;
- a graph canvas filling the remaining area;
- zoom-in, zoom-out, and fit controls.

Use Cytoscape.js with its Canvas renderer and the built-in force-directed layout.
The layout runs without animation when a graph is loaded so the first stable view
appears immediately.

Graph interaction:

- wheel or pinch zooms;
- background drag pans;
- `+`, `-`, and `0` perform zoom in, zoom out, and fit;
- hovering a node shows its title and incoming/outgoing counts;
- the current note has the primary background, heavier border, larger node size,
  and a halo;
- clicking a node opens that note through `documentSession.openPath`, then closes
  the overlay;
- Escape and the close button dismiss the overlay without navigating.

If the current note has no workspace path, the overlay still shows the workspace
graph, emphasizes no node, and displays a compact notice.

## Commands

All controls enter through the app command runtime:

- `view:showRightSidebar` with input `{ view: "wikilinks" | "citations" |
  null }`; null closes the expanded panel.
- `view:showNetworkGraph` with null input.

The three status-bar buttons register these commands. Probe and future MCP
triggers use the same command ids.

## Error and performance behavior

- Rust skips unreadable note files and reports the skipped count.
- A complete scan failure leaves the last successful snapshot unavailable rather
  than rendering partial, misleading data.
- Panels expose a retry action after a scan failure.
- Graph indexing runs only when first needed and is reused by the panels.
- The graph never parses workspace files through remark.
- Current-note extraction is scheduled after a document-change burst and is never
  run synchronously inside the input path.
- Graph layout, pan, and zoom do not read files.

## Accessibility

- Status-bar view buttons have localized accessible names and pressed states.
- Panel headings identify the active view.
- Link rows are real buttons with visible focus.
- The graph overlay has `role="dialog"` and `aria-modal="true"`.
- Hover information is supplementary; node identity is also conveyed through
  Cytoscape labels and accessible button/list surfaces for zoom controls.
- Escape follows the existing input-method rule and does not dismiss a surface
  while composition is active.

## Verification

### Rust

- Markdown and hidden-entry filtering matches the workspace tree.
- Windows separators and non-UTF-8 display paths remain safe.
- Symlinked directories are not followed.
- An unreadable file is skipped and counted.
- Wikilink aliases, duplicates, escapes, inline code, and fences follow the
  shared parser fixtures.
- Frontmatter ID/title and heading fallback match current note identity examples.

### Node checks

- Target resolution matches `documentManager` filename/id precedence.
- Edges are deduplicated and retain self-links and cycles.
- Incoming/outgoing counts agree with the edge list.
- Live current-note text overrides disk for unsaved outgoing links.
- Citation keys are unique and retain citation order for CSL formatting.
- Current-note path matching controls graph emphasis.

### App probes

- The status-bar buttons open, switch, and collapse each right-sidebar view.
- Outgoing, incoming, and unresolved groups update after edits and note changes.
- Citation rows contain only works cited by the current note and use the selected
  CSL style.
- The status-bar button always opens the graph overlay.
- The current node is visually emphasized.
- Hover metadata includes the title and link counts, and no path.
- Zoom controls change zoom, and fit returns all nodes to view.
- Clicking a node opens the correct note and closes the overlay.
- Escape closes the overlay.
- A pathless current note shows the workspace graph with the no-current-note
  notice.

The large-document performance probe confirms the graph path does not run the
remark parser once per workspace note and that first display remains responsive.
