# Right Sidebar and Workspace Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a right-side note information panel for wikilinks and cited references, plus a whole-workspace wikilink graph opened from the status bar.

**Architecture:** Rust performs one compact source scan of workspace Markdown files without building Markdown ASTs. TypeScript resolves those records into a cached graph/backlink index, fully parses only the current note, and drives separate right-sidebar and graph-overlay UI modules. Cytoscape.js renders the graph.

**Tech Stack:** Rust, Tauri 2, TypeScript 7, daisyUI 5, Cytoscape.js, the existing remark parser and citation-js bibliography service.

**Spec:** `docs/superpowers/specs/2026-12-02-right-sidebar-network-graph-design.md`

## Global Constraints

- The whole-workspace graph scans source without running remark once per file.
- Only the current note is fully parsed for authoritative outgoing links and citations.
- Rust path handling must compile and behave on macOS, Linux, and Windows.
- Unresolved wikilinks appear only in the Wikilinks panel, never in the graph.
- The graph contains direct resolved wikilinks only; self-links and cycles remain valid.
- Hover information is title plus incoming/outgoing counts only. Do not include the path.
- Wikilinks and Citations are status-bar controls for the right panel. There is no right icon rail.
- Network graph always opens the standalone overlay; it does not toggle it closed.
- Current-note changes update the index without rescanning the workspace.
- Every UI action goes through the command runtime.
- All visible strings exist in all eight locale catalogues.
- Use existing daisyUI semantic colors and component classes. Add custom CSS only for shapes the component library cannot express.
- Drive every app behaviour through the Tauri MCP probe harness. Restart the dev app after branch creation and before accepting probe results.
- Never merge or push without an explicit request in that turn.

---

## File Structure

### Rust

- `src-tauri/src/note_index/mod.rs` — public command facade and workspace validation.
- `src-tauri/src/note_index/model.rs` — serialized snapshot/source records.
- `src-tauri/src/note_index/identity.rs` — bounded frontmatter ID/title and first-heading extraction.
- `src-tauri/src/note_index/wikilinks.rs` — source-order wikilink target scanner.
- `src-tauri/src/note_index/scan.rs` — cross-platform recursive file walk and note construction.
- `src-tauri/src/lib.rs` — register the new module and Tauri command.

### Shared contracts and services

- `src/contracts/note_index.ts` — Rust snapshot, graph, note-link, and current-fact types.
- `src/contracts/right_sidebar.ts` — right-panel names and state.
- `src/contracts/index.ts` — explicit contract exports.
- `src/api/note_index.ts` — Tauri command seam.
- `src/services/note_index/graph.ts` — pure graph resolution, edge deduplication, and counts.
- `src/services/note_index/current.ts` — full current-note parse into wikilinks and citation sources.
- `src/services/note_index/index.ts` — snapshot cache, live current-note override, and lifecycle events.
- `src/services/bibliography/reference.ts` — cited-key report, including missing keys.
- `src/services/bibliography/index.ts` — cited-only CSL-formatted reference list.
- `src/services/documents/manager.ts` — announce catalogue invalidation.
- `src/services/events/contracts.ts` — new local facts.
- `src/services/events/index.ts` — explicit fact exports.

### Sidebar and status bar

- `src/ui/right_sidebar/shell.ts` — panel DOM and width.
- `src/ui/right_sidebar/navigation.ts` — selected view and open/close state.
- `src/ui/right_sidebar/commands.ts` — command registration and sidebar state fact.
- `src/ui/right_sidebar/views/wikilinks.ts` — outgoing, incoming, and unresolved lists.
- `src/ui/right_sidebar/views/citations.ts` — cited-only reference list.
- `src/ui/right_sidebar/index.ts` — domain entrypoint.
- `src/ui/status_bar/note_views.ts` — Wikilinks, Citations, and Network graph buttons.
- `src/ui/status_bar/index.ts` — public status-bar exports.
- `src/ui/network_graph/overlay.ts` — large floating overlay and Cytoscape lifecycle.
- `src/ui/network_graph/index.ts` — graph domain entrypoint.
- `src/ui/network_graph/icon.ts` — inline graph icon.
- `src/main.ts` — production composition.

### Tests and documentation

- `test/checks/check-note-index.mjs` — pure graph/index facts.
- `test/checks/check-bibliography-citations.mjs` — cited-only CSL report.
- `test/checks/check-command-contracts.mjs` — command payload additions.
- `test/probes/right-sidebar-wikilinks.js`
- `test/probes/right-sidebar-citations.js`
- `test/probes/network-graph.js`
- `docs/ai-context.md`
- `docs/architecture.md`
- `docs/structure.md`

---

### Task 1: Add the Rust workspace-note source scanner

**Files:**

- Create: `src-tauri/src/note_index/model.rs`
- Create: `src-tauri/src/note_index/identity.rs`
- Create: `src-tauri/src/note_index/wikilinks.rs`
- Create: `src-tauri/src/note_index/scan.rs`
- Create: `src-tauri/src/note_index/mod.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**

- Consumes: `std::fs`, `std::path`, the hidden-entry and Markdown naming convention already used by `files/listing.rs`.
- Produces: `WorkspaceNoteSnapshot`, `WorkspaceNoteSource`, and Tauri command `read_workspace_note_sources`.
- Produces: `wikilink_targets(source: &str) -> Vec<String>` for note-index tests.
- Produces: `note_identity(source: &str, path: &Path) -> (String, String)` returning `(target, title)`.

- [ ] **Step 1: Add the serialized records**

Create `src-tauri/src/note_index/model.rs`:

```rust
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
```

- [ ] **Step 2: Write the failing source-scanner tests**

Add these tests to `src-tauri/src/note_index/wikilinks.rs` and
`src-tauri/src/note_index/identity.rs`:

```rust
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
```

Add these tests to `src-tauri/src/note_index/scan.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> std::path::PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("yi-note-index-{stamp}"));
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

        let snapshot =
            read_workspace_note_sources(dir.to_string_lossy().into_owned()).unwrap();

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

        let snapshot =
            read_workspace_note_sources(dir.to_string_lossy().into_owned()).unwrap();
        assert!(snapshot.notes.is_empty());
    }
}
```

- [ ] **Step 3: Run the tests to verify they fail**

Run:

```bash
cargo test --manifest-path src-tauri/Cargo.toml note_index
```

Expected: compile failure because `wikilink_targets`, `note_identity`, and `read_workspace_note_sources` do not exist.

- [ ] **Step 4: Implement the source scanner**

`wikilinks.rs` must use a single pass with these states:

```rust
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
            if let Some((inner, next)) = scan_wikilink(source, index + 2) {
                let target = inner.split('|').next().unwrap_or_default().trim();
                if !target.is_empty() {
                    targets.push(target.to_string());
                }
                index = next;
                continue;
            }
        }
        if bytes[index] == b'\n' {
            line_start = index + 1;
        }
        index += 1;
    }
    targets
}
```

Implement `fence_marker`, `skip_inline_code`, and `scan_wikilink` beside it.
`scan_wikilink` rejects `[`, newline, and end-of-input before `]]`.

`identity.rs` reads the opening `---` block, supports quoted or unquoted
`id`/`title` values, removes inline comments from unquoted values, then falls
back to the first ATX heading and the filename stem.

`scan.rs` recursively reads visible directories without following symlinks:

```rust
pub(super) fn read_workspace_note_sources(
    workspace: String,
) -> Result<WorkspaceNoteSnapshot, String> {
    let root = PathBuf::from(&workspace);
    if !root.is_dir() {
        return Err(crate::i18n::now("files.notAFolder", &[("path", &workspace)]));
    }
    let mut notes = Vec::new();
    let mut skipped = 0usize;
    walk(&root, &mut notes, &mut skipped)
        .map_err(|error| crate::i18n::path_error("files.readFailed", root.display(), error))?;
    notes.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(WorkspaceNoteSnapshot { notes, skipped })
}
```

The per-file read uses `fs::read_to_string`; on failure increment `skipped` and
continue.

- [ ] **Step 5: Register the public command**

Create `src-tauri/src/note_index/mod.rs`:

```rust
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

pub use model::{WorkspaceNoteSnapshot, WorkspaceNoteSource};

#[tauri::command]
pub fn read_workspace_note_sources(
    workspace: String,
) -> Result<WorkspaceNoteSnapshot, String> {
    scan::read_workspace_note_sources(workspace)
}
```

At the top of `src-tauri/src/lib.rs`, add `mod note_index;`. In
`tauri::generate_handler!`, add:

```rust
note_index::read_workspace_note_sources,
```

- [ ] **Step 6: Run the scanner tests and Rust suite**

Run:

```bash
cargo test --manifest-path src-tauri/Cargo.toml note_index
cargo test --manifest-path src-tauri/Cargo.toml
```

Expected: all tests pass, including the existing 159 tests.

- [ ] **Step 7: Commit**

```bash
git add src-tauri/src/note_index src-tauri/src/lib.rs
git commit -m "feat(note-index): scan workspace note sources"
```

---

### Task 2: Add neutral note-index contracts, API seam, and pure graph rules

**Files:**

- Create: `src/contracts/note_index.ts`
- Modify: `src/contracts/index.ts`
- Create: `src/api/note_index.ts`
- Create: `src/services/note_index/graph.ts`
- Create: `test/checks/check-note-index.mjs`

**Interfaces:**

- Consumes: Task 1 `WorkspaceNoteSnapshot`.
- Produces: `buildWorkspaceGraph(snapshot, current, resolve): WorkspaceGraph`.
- Produces: `currentNoteLinks(graph, currentId, current): { outgoing, incoming, unresolved }`.

- [ ] **Step 1: Define the shared types**

Create `src/contracts/note_index.ts` with:

```ts
export interface WorkspaceNoteSource {
  readonly path: string;
  readonly target: string;
  readonly title: string;
  readonly outgoing: readonly string[];
}

export interface WorkspaceNoteSnapshot {
  readonly notes: readonly WorkspaceNoteSource[];
  readonly skipped: number;
}

export interface WorkspaceGraphNode {
  readonly id: string;
  readonly target: string;
  readonly title: string;
  readonly incoming: number;
  readonly outgoing: number;
}

export interface WorkspaceGraphEdge {
  readonly source: string;
  readonly target: string;
  readonly rawTarget: string;
}

export interface WorkspaceGraph {
  readonly nodes: readonly WorkspaceGraphNode[];
  readonly edges: readonly WorkspaceGraphEdge[];
  readonly skipped: number;
  readonly currentId: string | null;
}

export interface CurrentNoteSource {
  readonly path: string | null;
  readonly title: string;
  readonly outgoing: readonly string[];
}

export interface CurrentNoteLinks {
  readonly outgoing: readonly { target: string; title: string; path: string }[];
  readonly incoming: readonly { target: string; title: string; path: string }[];
  readonly unresolved: readonly string[];
}
```

Export these types from `src/contracts/index.ts` with named type exports.

- [ ] **Step 2: Add the API seam**

Create `src/api/note_index.ts`:

```ts
/**
 * The workspace note-source snapshot, as the Rust index returns it.
 *
 * May import: the app command seam. Upholds: the page does not walk the workspace itself.
 */

import { invoke } from '@tauri-apps/api/core';
import type { WorkspaceNoteSnapshot } from '../contracts';

export async function readWorkspaceNoteSources(
  workspace: string
): Promise<WorkspaceNoteSnapshot> {
  return await invoke<WorkspaceNoteSnapshot>('read_workspace_note_sources', {
    workspace
  });
}
```

- [ ] **Step 3: Write the failing pure graph test**

Create `test/checks/check-note-index.mjs` using the established rolldown bundling
helper:

```js
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = mkdtempSync(join(tmpdir(), 'yi-note-index-'));
const bundle = await rolldown({
  input: 'src/services/note_index/graph.ts',
  logLevel: 'silent',
  platform: 'node'
});
const { output } = await bundle.generate({ format: 'esm' });
await bundle.close();
const file = join(directory, 'graph.mjs');
writeFileSync(file, output.find((chunk) => chunk.type === 'chunk').code);
const { buildWorkspaceGraph, currentNoteLinks } = await import(pathToFileURL(file).href);

const notes = [
  { path: '/n/a.md', target: 'a', title: 'A', outgoing: ['b', 'a'] },
  { path: '/n/b.md', target: 'b', title: 'B', outgoing: ['a', 'missing'] },
  { path: '/n/c.md', target: 'c', title: 'C', outgoing: [] }
];
const paths = new Map(notes.map((note) => [note.target, note.path]));
const graph = buildWorkspaceGraph(
  { notes, skipped: 2 },
  { path: '/n/a.md', title: 'A', outgoing: ['c'] },
  (target) => paths.get(target) ?? null
);

const failures = [];
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(`${name}\n  expected ${e}\n  actual   ${a}`);
};

check(
  'edges are unique and sorted by source then target',
  graph.edges,
  [
    { source: '/n/a.md', target: '/n/c.md', rawTarget: 'c' },
    { source: '/n/b.md', target: '/n/a.md', rawTarget: 'a' }
  ]
);
check(
  'counts include self-links and live current-note overrides',
  graph.nodes,
  [
    { id: '/n/a.md', target: 'a', title: 'A', incoming: 1, outgoing: 1 },
    { id: '/n/b.md', target: 'b', title: 'B', incoming: 0, outgoing: 1 },
    { id: '/n/c.md', target: 'c', title: 'C', incoming: 1, outgoing: 0 }
  ]
);
check(
  'current links split resolved and unresolved targets',
  currentNoteLinks(graph, '/n/a.md', {
    path: '/n/a.md',
    title: 'A',
    outgoing: ['c']
  }),
  {
    outgoing: [{ target: 'c', title: 'C', path: '/n/c.md' }],
    incoming: [{ target: 'b', title: 'B', path: '/n/b.md' }],
    unresolved: []
  }
);
check('the skipped count survives graph construction', graph.skipped, 2);
check('the current path is the emphasized node id', graph.currentId, '/n/a.md');

const selfGraph = buildWorkspaceGraph(
  {
    notes: [{ path: '/n/self.md', target: 'self', title: 'Self', outgoing: ['self'] }],
    skipped: 0
  },
  null,
  (target) => (target === 'self' ? '/n/self.md' : null)
);
check('a self-link remains one edge and one incoming count', selfGraph.nodes, [
  { id: '/n/self.md', target: 'self', title: 'Self', incoming: 1, outgoing: 1 }
]);

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('note index: graph and link facts agree');
```

- [ ] **Step 4: Run the check to verify it fails**

Run:

```bash
node test/checks/check-note-index.mjs
```

Expected: failure because `src/services/note_index/graph.ts` does not exist.

- [ ] **Step 5: Implement the pure graph rules**

Create `src/services/note_index/graph.ts` with the exported signatures:

```ts
export function buildWorkspaceGraph(
  snapshot: WorkspaceNoteSnapshot,
  current: CurrentNoteSource | null,
  resolve: (target: string) => string | null
): WorkspaceGraph;

export function currentNoteLinks(
  graph: WorkspaceGraph,
  currentId: string | null,
  current: CurrentNoteSource | null
): CurrentNoteLinks;
```

The builder:

1. copies snapshot notes into a path-keyed map;
2. replaces the current path’s outgoing targets with the live override;
3. resolves each target;
4. stores edges in a `Set` keyed by `${source}\0${target}`;
5. calculates counts while sorting edges and nodes deterministically.

`currentNoteLinks` derives incoming, outgoing, and unresolved rows from the graph
and the current note’s original target spelling. The current source is passed
explicitly because unresolved targets exist only there. Resolved outgoing rows
read the matching edge’s `rawTarget`; unresolved rows keep source order and are
deduplicated once.

- [ ] **Step 6: Run the check and TypeScript**

Run:

```bash
node test/checks/check-note-index.mjs
npx tsc --noEmit
```

Expected: PASS and no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/contracts/note_index.ts src/contracts/index.ts \
  src/api/note_index.ts src/services/note_index/graph.ts \
  test/checks/check-note-index.mjs
git commit -m "feat(note-index): add graph rules and api seam"
```

---

### Task 3: Build the live note-index service and invalidation facts

**Files:**

- Create: `src/services/note_index/current.ts`
- Create: `src/services/note_index/index.ts`
- Modify: `src/services/documents/manager.ts`
- Modify: `src/services/events/contracts.ts`
- Modify: `src/services/events/index.ts`
- Modify: `test/checks/check-note-index.mjs`

**Interfaces:**

- Consumes: Tasks 1–2 and `parseMarkdown`, `walk`, `wikilinkParts`, `parseCitation`.
- Produces: `noteIndex.ensure(): Promise<WorkspaceGraph>`.
- Produces: `noteIndex.links(): CurrentNoteLinks`.
- Produces: `noteIndex.citationSources(): readonly string[]`.
- Produces events `document_catalogue_changed` and `note_index_changed`.

- [ ] **Step 1: Add failing current-note extraction checks**

Extend `check-note-index.mjs` to bundle `src/services/note_index/current.ts` and
check:

```js
const facts = extractCurrentNoteFacts([
  'See [[Alpha|shown]] and [[Missing]].',
  'A citation [@smith2020, p. 4] plus @jones2019.',
  'Escaped \\[[No]] and `[[Code]]`.'
].join('\n'));

check('current wikilinks preserve targets and source order', facts.outgoing, [
  'Alpha',
  'Missing'
]);
check('current citation sources preserve their parser values', facts.citationSources, [
  '[@smith2020, p. 4]',
  '@jones2019'
]);
```

- [ ] **Step 2: Run it to verify failure**

Run:

```bash
node test/checks/check-note-index.mjs
```

Expected: failure because `extractCurrentNoteFacts` does not exist.

- [ ] **Step 3: Implement current-note extraction**

Create `src/services/note_index/current.ts`:

```ts
export interface CurrentNoteFacts {
  readonly outgoing: readonly string[];
  readonly citationSources: readonly string[];
}

export function extractCurrentNoteFacts(markdown: string): CurrentNoteFacts {
  const outgoing: string[] = [];
  const citationSources: string[] = [];
  walk(parseMarkdown(markdown), (node) => {
    if (node.type === 'wikilink') {
      outgoing.push(wikilinkParts(String(node.value)).target);
    }
    if (node.type === 'citation') {
      citationSources.push(String(node.value));
    }
  });
  return { outgoing, citationSources };
}
```

The module header must state that this is the only whole-note parse outside the
editor.

- [ ] **Step 4: Add the lifecycle facts**

In `src/services/events/contracts.ts`, add:

```ts
document_catalogue_changed: null;
note_index_changed: null;
```

Both are `'local'` in `EVENT_BOUNDARIES`. Export constants:

```ts
export const DOCUMENT_CATALOGUE_CHANGED = 'document_catalogue_changed' as const;
export const NOTE_INDEX_CHANGED = 'note_index_changed' as const;
```

Export them from `src/services/events/index.ts`.

In `DocumentManager.invalidate()`, emit the catalogue fact after clearing caches:

```ts
void eventManager.emit(DOCUMENT_CATALOGUE_CHANGED);
```

- [ ] **Step 5: Implement the note-index service**

Create `src/services/note_index/index.ts`. It owns:

- the cached `WorkspaceNoteSnapshot`;
- the cached `WorkspaceGraph`;
- the current note’s full-parser facts;
- a scheduled current-fact refresh;
- listeners for `DOCUMENT_CATALOGUE_CHANGED`, `WORKSPACE_CHANGED`,
  `DOCUMENT_CHANGED`, and `DOCUMENT_SESSION_CHANGED`.

Use these public methods:

```ts
async ensure(): Promise<WorkspaceGraph>;
links(): CurrentNoteLinks;
allLinks(): CurrentNoteLinks;
citationSources(): readonly string[];
invalidate(): void;
```

On first `ensure()`:

1. read `configManager.get()?.workspace`;
2. call `readWorkspaceNoteSources(workspace)`;
3. build the current facts from `documentSession.current()?.content ?? ''`;
4. call `buildWorkspaceGraph` with `await documentManager.resolve(target)` for
   unique targets;
5. cache and emit `NOTE_INDEX_CHANGED`.

On `DOCUMENT_CHANGED`, retain `event.payload.text` as the current text override
and schedule `refreshCurrentFacts()` after 80 ms. The refresh parses only that
override, updates the cached graph, then emits `NOTE_INDEX_CHANGED`. Reading the
text from the event avoids depending on listener registration order around the
session's own document-change listener. A later edit replaces the pending timer.

On `DOCUMENT_SESSION_CHANGED`, replace the override with
`documentSession.current()?.content ?? ''` and schedule the same refresh
immediately after the session has changed.

- [ ] **Step 6: Run the check and typecheck**

Run:

```bash
node test/checks/check-note-index.mjs
npx tsc --noEmit
```

Expected: PASS and no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/services/note_index \
  src/services/documents/manager.ts \
  src/services/events/contracts.ts src/services/events/index.ts \
  test/checks/check-note-index.mjs
git commit -m "feat(note-index): keep graph and current links live"
```

---

### Task 4: Format only the current note’s cited bibliography

**Files:**

- Modify: `src/services/bibliography/reference.ts`
- Modify: `src/services/bibliography/index.ts`
- Create: `test/checks/check-bibliography-citations.mjs`

**Interfaces:**

- Consumes: current citation source strings from Task 3.
- Produces: `citedReferenceReport(sources, holds)`.
- Produces: `bibliographyManager.citedReferences(sources)`.

- [ ] **Step 1: Write the failing cited-reference check**

Create `test/checks/check-bibliography-citations.mjs`:

```js
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = mkdtempSync(join(tmpdir(), 'yi-citation-report-'));
const load = async (input, name) => {
  const bundle = await rolldown({ input, logLevel: 'silent', platform: 'node' });
  const { output } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const file = join(directory, `${name}.mjs`);
  writeFileSync(file, output.find((chunk) => chunk.type === 'chunk').code);
  return await import(pathToFileURL(file).href);
};

const { citedReferenceReport } = await load(
  'src/services/bibliography/reference.ts',
  'reference'
);

const failures = [];
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(`${name}\n  expected ${e}\n  actual   ${a}`);
};

const report = citedReferenceReport(
  ['[@b, p. 2; @a]', '@b', '[@missing]'],
  (key) => key === 'a' || key === 'b'
);

check('cited keys are unique and keep first-seen order', report.cited, ['b', 'a']);
check('held keys are listed in the same order', report.held, ['b', 'a']);
check('missing keys are named once', report.missing, ['missing']);

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('bibliography citations: cited-only report agrees');
```

- [ ] **Step 2: Run it to verify failure**

Run:

```bash
node test/checks/check-bibliography-citations.mjs
```

Expected: failure because `citedReferenceReport` does not exist.

- [ ] **Step 3: Implement the pure report**

Add to `src/services/bibliography/reference.ts`:

```ts
export interface CitedReferenceReport {
  readonly cited: readonly string[];
  readonly held: readonly string[];
  readonly missing: readonly string[];
}

export function citedReferenceReport(
  sources: readonly string[],
  holds: (id: string) => boolean
): CitedReferenceReport {
  const cited: string[] = [];
  for (const source of sources) {
    for (const item of parseCitation(source).items) {
      if (!cited.includes(item.id)) {
        cited.push(item.id);
      }
    }
  }
  return {
    cited,
    held: cited.filter(holds),
    missing: cited.filter((id) => !holds(id))
  };
}
```

Keep `referenceIds` as a wrapper over this rule or refactor it to use the same
key walk without changing its output.

- [ ] **Step 4: Add cited-only CSL formatting**

Add this public method to `BibliographyManager`:

```ts
citedReferences(sources: readonly string[]): {
  report: CitedReferenceReport;
  entries: readonly string[];
} {
  const report = citedReferenceReport(sources, (id) => this.holds(id));
  if (!bibliography || report.held.length === 0) {
    return { report, entries: [] };
  }
  return {
    report,
    entries: this.formatBibliographyEntries(report.held)
  };
}
```

Extract the existing bibliography formatting block from `referenceUncached`
into `formatBibliographyEntries(ids)` and have both callers use it.

- [ ] **Step 5: Run the check and typecheck**

Run:

```bash
node test/checks/check-bibliography-citations.mjs
npx tsc --noEmit
```

Expected: PASS and no type errors.

- [ ] **Step 6: Commit**

```bash
git add src/services/bibliography/reference.ts \
  src/services/bibliography/index.ts \
  test/checks/check-bibliography-citations.mjs
git commit -m "feat(citations): format cited works only"
```

---

### Task 5: Add right-sidebar state, commands, status-bar controls, and localization

**Files:**

- Create: `src/contracts/right_sidebar.ts`
- Modify: `src/contracts/index.ts`
- Modify: `src/services/events/contracts.ts`
- Modify: `src/services/events/index.ts`
- Modify: `src/commands/contracts.ts`
- Create: `src/ui/right_sidebar/shell.ts`
- Create: `src/ui/right_sidebar/navigation.ts`
- Create: `src/ui/right_sidebar/commands.ts`
- Create: `src/ui/right_sidebar/index.ts`
- Create: `src/ui/status_bar/note_views.ts`
- Modify: `src/ui/status_bar/index.ts`
- Modify: all `locales/*.json`
- Modify: `test/checks/check-command-contracts.mjs`

**Interfaces:**

- Produces: `RightSidebarViewName = 'wikilinks' | 'citations'`.
- Produces: `RightSidebarState`.
- Produces: `RightSidebarShell`, `RightSidebarNavigation`.
- Produces: `NoteViewStatus`.
- Produces commands `view:showRightSidebar` and `view:showNetworkGraph`.

- [ ] **Step 1: Add the failing command contract checks**

Extend `test/checks/check-command-contracts.mjs`:

```js
check(
  'a right-sidebar command accepts a named view or null',
  parseCommandInput('view:showRightSidebar', { view: 'wikilinks' }),
  { view: 'wikilinks' }
);
check(
  'null closes the right sidebar',
  parseCommandInput('view:showRightSidebar', { view: null }),
  { view: null }
);
rejects('a right-sidebar command rejects an unknown view', 'view:showRightSidebar', {
  view: 'graph'
});
check(
  'the network graph command takes no input',
  parseCommandInput('view:showNetworkGraph', null),
  null
);
```

- [ ] **Step 2: Run it to verify failure**

Run:

```bash
node test/checks/check-command-contracts.mjs
```

Expected: failure because the command ids do not exist.

- [ ] **Step 3: Add the typed state and command contracts**

Create `src/contracts/right_sidebar.ts`:

```ts
export type RightSidebarViewName = 'wikilinks' | 'citations';

export interface RightSidebarState {
  readonly view: RightSidebarViewName | null;
  readonly visible: boolean;
}

export interface ShowRightSidebarInput {
  readonly view: RightSidebarViewName | null;
}
```

Export it from `src/contracts/index.ts`.

Add `right_sidebar_changed: RightSidebarState` to `AppEvents`, as a local fact.
Add a parser in `src/commands/contracts.ts`:

```ts
function parseShowRightSidebar(value: unknown): ShowRightSidebarInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CommandInputError('right sidebar input must be an object');
  }
  const view = (value as { view?: unknown }).view;
  if (view === null) {
    return { view: null };
  }
  if (view !== 'wikilinks' && view !== 'citations') {
    throw new CommandInputError('right sidebar view must be wikilinks, citations, or null');
  }
  return { view };
}
```

Add:

```ts
'view:showRightSidebar': CommandContract<ShowRightSidebarInput>;
'view:showNetworkGraph': NoInputContract;
```

Register both with `effect: 'none'`, `timing: 'sync'`, `exposure: 'public'`.

- [ ] **Step 4: Implement the shell and navigation**

`RightSidebarShell` renders:

```text
<aside data-right-sidebar class="hidden w-80 shrink-0 border-l border-base-300 bg-base-200 flex-col">
  <header>title + close</header>
  <div data-right-sidebar-content class="min-h-0 flex-1 overflow-auto"></div>
</aside>
```

Its public surface:

```ts
interface RightSidebarView {
  readonly id: RightSidebarViewName;
  readonly element: HTMLElement;
  activate?(): void;
  deactivate?(): void;
}

show(view: RightSidebarView | null): void;
state(): RightSidebarState;
```

`RightSidebarNavigation` owns the current view and calls
`plan(view)`: if no view or `view === current`, close; otherwise show the view.
It emits `RIGHT_SIDEBAR_CHANGED` after every state change.

`registerRightSidebarCommands(navigation, openGraph)` registers the two command
implementations. `view:showNetworkGraph` calls `openGraph()` directly.

- [ ] **Step 5: Build the status-bar controls**

Create `src/ui/status_bar/note_views.ts`. It creates three `btn btn-ghost`
buttons using `STATUS_BUTTON`, each with an inline SVG and no text:

- Wikilinks requests `view:showRightSidebar` with `{ view: 'wikilinks' }`.
- Citations requests `view:showRightSidebar` with `{ view: 'citations' }`.
- Network graph requests `view:showNetworkGraph`.

The first two listen to `RIGHT_SIDEBAR_CHANGED` and set
`aria-pressed` plus `btn-active` only when their view is visible. All three set
`title`, `aria-label`, and `data-note-view`.

Use `STATUS_BUTTON` sizing and existing status-bar grouping. Do not create a
right-sidebar icon rail.

- [ ] **Step 6: Add every locale key**

Add these English keys to all eight catalogues and translate each naturally in
the catalog's existing voice:

```json
{
  "noteView.wikilinks": "Wikilinks",
  "noteView.citations": "Citations",
  "noteView.graph": "Network graph",
  "rightSidebar.close": "Close panel",
  "rightSidebar.outgoing": "Outgoing",
  "rightSidebar.incoming": "Incoming",
  "rightSidebar.unresolved": "Unresolved",
  "rightSidebar.outgoing.empty": "This note links to no other notes.",
  "rightSidebar.incoming.empty": "No notes link here.",
  "rightSidebar.unresolved.empty": "Every wiki target resolves.",
  "rightSidebar.loadFailed": "Could not index the workspace: {message}",
  "rightSidebar.retry": "Retry",
  "rightSidebar.skipped": "{count} notes could not be read.",
  "citations.empty": "This note has no citations.",
  "citations.unavailable": "No bibliography is configured or loaded.",
  "citations.missing": "Not found in the bibliography: {keys}",
  "graph.title": "Workspace network",
  "graph.close": "Close graph",
  "graph.loading": "Building the workspace graph…",
  "graph.empty": "This workspace has no linked notes.",
  "graph.failed": "Could not build the workspace graph: {message}",
  "graph.retry": "Retry",
  "graph.currentOutside": "The current note is not in this workspace.",
  "graph.zoomIn": "Zoom in",
  "graph.zoomOut": "Zoom out",
  "graph.fit": "Fit graph",
  "graph.nodeInfo": "{title} · {incoming} in · {outgoing} out",
  "graph.skipped": "{count} notes could not be read."
}
```

Run:

```bash
npm run check
```

Expected: locale key-count and usage checks pass.

- [ ] **Step 7: Run command and type checks**

Run:

```bash
node test/checks/check-command-contracts.mjs
npx tsc --noEmit
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/contracts/right_sidebar.ts src/contracts/index.ts \
  src/services/events/contracts.ts src/services/events/index.ts \
  src/commands/contracts.ts src/ui/right_sidebar \
  src/ui/status_bar/note_views.ts src/ui/status_bar/index.ts \
  locales test/checks/check-command-contracts.mjs
git commit -m "feat(ui): add note-view status controls"
```

---

### Task 6: Implement the Wikilinks right-sidebar view

**Files:**

- Create: `src/ui/right_sidebar/views/wikilinks.ts`
- Modify: `src/ui/right_sidebar/index.ts`
- Create: `test/probes/right-sidebar-wikilinks.js`

**Interfaces:**

- Consumes: `noteIndex`, `NOTE_INDEX_CHANGED`, `documentSession.openPath`.
- Implements: `RightSidebarView` with id `"wikilinks"`.

- [ ] **Step 1: Write the failing app probe**

Create `test/probes/right-sidebar-wikilinks.js`. The probe must:

1. create a workspace under `$HOME` with `A.md`, `B.md`, and `C.md`;
2. give A links to B and `Missing`, and B a link to A;
3. open A;
4. call `view:showRightSidebar` with `{ view: "wikilinks" }`;
5. wait for `[data-right-sidebar-view="wikilinks"]`;
6. assert the three section titles and exact rows;
7. click B and assert B becomes current while the sidebar stays visible;
8. type a new `[[C]]` into B and assert it appears under Outgoing after the
   note-index refresh.

Use `window.__t` helpers and remove its workspace in `finally`. Add
`@needs-workspace` in the header.

- [ ] **Step 2: Run it to verify failure**

Run:

```bash
npm run probe -- --with-workspace test/probes/right-sidebar-wikilinks.js
```

Expected: no `[data-right-sidebar-view="wikilinks"]` exists.

- [ ] **Step 3: Implement the view**

Create `src/ui/right_sidebar/views/wikilinks.ts`:

- extends a small `BaseComponent`;
- implements `RightSidebarView`;
- sets `data-right-sidebar-view="wikilinks"`;
- creates three `SidebarSection` instances;
- renders rows as `button.btn.btn-ghost.btn-sm.justify-start`;
- shows title text for resolved rows and raw target text for unresolved rows;
- binds one `NOTE_INDEX_CHANGED` listener;
- re-renders from `noteIndex.links()` without rereading files.

Clicking a resolved row calls:

```ts
void documentSession.openPath(row.path).catch((error) => {
  void eventManager.emit(MESSAGE_EVENT, {
    text: error instanceof Error ? error.message : String(error)
  });
});
```

When `noteIndex.ensure()` reports skipped files, render
`rightSidebar.skipped` as one compact status line above the sections.

- [ ] **Step 4: Run the probe**

Run:

```bash
npm run probe -- --with-workspace test/probes/right-sidebar-wikilinks.js
```

Expected: all checks pass.

- [ ] **Step 5: Commit**

```bash
git add src/ui/right_sidebar/views/wikilinks.ts \
  src/ui/right_sidebar/index.ts test/probes/right-sidebar-wikilinks.js
git commit -m "feat(sidebar): list current-note wikilinks"
```

---

### Task 7: Implement the cited-only Citations view

**Files:**

- Create: `src/ui/right_sidebar/views/citations.ts`
- Modify: `src/ui/right_sidebar/index.ts`
- Create: `test/probes/right-sidebar-citations.js`

**Interfaces:**

- Consumes: `noteIndex.citationSources()`, `bibliographyManager.citedReferences()`, `NOTE_INDEX_CHANGED`, `CITATION_UPDATED`.
- Implements: `RightSidebarView` with id `"citations"`.

- [ ] **Step 1: Write the failing app probe**

Create `test/probes/right-sidebar-citations.js` with `@needs-workspace`. Use the
fixture workspace and `zotero.bib`.

The probe opens a note containing:

```md
Cited: [@smith2020, p. 4] and @jones2019.
```

It opens the Citations view and checks:

- exactly the Smith (2020) and Jones (2019) entries are listed;
- the visible text matches the configured CSL style result from
  `bibliographyManager.citedReferences(sources)`;
- a note with no citations shows `citations.empty`;
- an unknown key remains named through `citations.missing`.

- [ ] **Step 2: Run it to verify failure**

Run:

```bash
npm run probe -- --with-workspace --fixture default-document.md \
  test/probes/right-sidebar-citations.js
```

Expected: no `[data-right-sidebar-view="citations"]` exists.

- [ ] **Step 3: Implement the view**

Create `src/ui/right_sidebar/views/citations.ts`. It:

- sets `data-right-sidebar-view="citations"`;
- renders an ordered list with `list-decimal` and compact reference spacing;
- asks `noteIndex.citationSources()`;
- calls `bibliographyManager.citedReferences(sources)`;
- renders formatted entries exactly as returned;
- renders missing-key text separately;
- subscribes to `NOTE_INDEX_CHANGED` and `CITATION_UPDATED`;
- keeps the last successfully formatted list visible while a bibliography reload
  is in progress.

- [ ] **Step 4: Run the probe**

Run:

```bash
npm run probe -- --with-workspace --fixture default-document.md \
  test/probes/right-sidebar-citations.js
```

Expected: all checks pass.

- [ ] **Step 5: Commit**

```bash
git add src/ui/right_sidebar/views/citations.ts \
  src/ui/right_sidebar/index.ts test/probes/right-sidebar-citations.js
git commit -m "feat(sidebar): list cited bibliography entries"
```

---

### Task 8: Add the Cytoscape workspace graph overlay

**Files:**

- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `src/ui/network_graph/icon.ts`
- Create: `src/ui/network_graph/overlay.ts`
- Create: `src/ui/network_graph/index.ts`
- Create: `test/probes/network-graph.js`

**Interfaces:**

- Consumes: `noteIndex.ensure()`, `WorkspaceGraph`, `DOCUMENT_SESSION_CHANGED`, `NOTE_INDEX_CHANGED`.
- Produces: `NetworkGraphOverlay.open(): Promise<void>` and `close(): void`.
- Produces an inline `NETWORK_GRAPH_ICON`.

- [ ] **Step 1: Install the renderer**

Run:

```bash
npm install cytoscape
npm install --save-dev @types/cytoscape
```

Expected: both lockfile sections update and `npm ls cytoscape @types/cytoscape` resolves.

- [ ] **Step 2: Write the failing graph probe**

Create `test/probes/network-graph.js` with a workspace containing:

```text
A.md -> B.md, C.md
B.md -> A.md
C.md -> A.md
D.md -> C.md
```

The probe:

1. opens A;
2. calls `view:showNetworkGraph`;
3. waits for `[data-network-graph].is-open`;
4. checks four nodes and five edges through `data-network-graph-stats`;
5. checks `[data-graph-current-node="/.../A.md"]`;
6. checks zoom in/out/fit data attributes change;
7. hovers a node and checks the card contains title plus counts and no workspace
   path;
8. clicks D and checks D opens and the overlay closes;
9. reopens the overlay and checks Escape closes it.

- [ ] **Step 3: Run it to verify failure**

Run:

```bash
npm run probe -- --with-workspace test/probes/network-graph.js
```

Expected: no `[data-network-graph]` exists.

- [ ] **Step 4: Implement the overlay shell**

Create `NetworkGraphOverlay extends FloatingSurface` with:

```ts
super([
  'fixed', 'inset-0', 'z-[71]', 'flex', 'items-center',
  'justify-center', 'bg-black/30'
]);
```

The panel is:

```ts
'relative flex h-[min(52rem,90vh)] w-[min(82rem,94vw)] flex-col overflow-hidden rounded-lg border border-base-300 bg-base-100 shadow-xl'
```

Use `role="dialog"`, `aria-modal="true"`, a labelled title, a close button, a
loading status, a retry button, and a graph container.

The zoom controls are `btn btn-ghost btn-sm btn-square`.

- [ ] **Step 5: Render the graph**

On `open()`:

1. make the overlay visible;
2. await `noteIndex.ensure()`;
3. convert graph nodes/edges to Cytoscape elements;
4. destroy any previous Cytoscape instance;
5. initialize:

```ts
this.core = cytoscape({
  container: this.canvas,
  elements,
  layout: { name: 'cose', animate: false, fit: true, padding: 36 },
  minZoom: 0.05,
  maxZoom: 4,
  wheelSensitivity: 0.2,
  style: graphStyle()
});
```

Styles:

- ordinary nodes use `base-200` background, `base-content` text, and a compact
  label;
- `node.current` uses `primary` background, `primary-content` text, a heavier
  border, larger width/height, and a halo;
- edges use `base-content` at low opacity.

Bind:

```ts
this.core.on('tap', 'node', (event) => void this.openNode(event.target.id()));
this.core.on('mouseover', 'node', (event) => this.showInfo(event.target));
this.core.on('mouseout', 'node', () => this.hideInfo());
this.core.on('pan zoom', () => this.hideInfo());
```

`openNode(path)` awaits `documentSession.openPath(path)`, closes the overlay only
on success, and reports failures through `MESSAGE_EVENT`.

When `graph.currentId === null`, render `graph.currentOutside` and do not add the
`current` class to any node. When `graph.skipped > 0`, render `graph.skipped` in
the header status.

- [ ] **Step 6: Add graph controls and test seams**

Expose read-only data attributes for probes:

- `data-network-graph`
- `data-network-graph-stats="nodes:edges"`
- `data-graph-current-node`
- `data-graph-zoom`
- `data-graph-info`

The `+`, `-`, and `0` controls adjust the Cytoscape zoom or call `fit`.
The same keys work while the overlay is open. Use `event.isComposing` when
handling Escape.

- [ ] **Step 7: Run the graph probe**

Run:

```bash
npm run probe -- --with-workspace test/probes/network-graph.js
```

Expected: all checks pass.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json src/ui/network_graph \
  test/probes/network-graph.js
git commit -m "feat(graph): render workspace wikilink network"
```

---

### Task 9: Wire the feature into the shell and run the complete verification

**Files:**

- Modify: `src/main.ts`
- Modify: `src/ui/content_shell.ts` only if layout requires an explicit class.
- Modify: `docs/ai-context.md`
- Modify: `docs/architecture.md`
- Modify: `docs/structure.md`
- Modify: `test/README.md` and `docs/testing.md` if their probe indexes are generated manually.

**Interfaces:**

- Consumes: all prior tasks.
- Produces: production shell with note-index service, right sidebar navigation,
  status-bar controls, and graph overlay.

- [ ] **Step 1: Compose the feature**

In `createAppShell()`:

1. create the Wikilinks and Citations views;
2. create `RightSidebarShell` and `RightSidebarNavigation`;
3. create `NetworkGraphOverlay`;
4. register `view:showRightSidebar` and `view:showNetworkGraph`;
5. mount the right sidebar after the editor in `ContentShell`;
6. add `NoteViewStatus` to the status bar’s right group before the existing
   layout control;
7. leave the left sidebar and its controls unchanged.

The graph callback is:

```ts
() => void networkGraph.open()
```

Closing the right panel must not move or recreate the editor.

- [ ] **Step 2: Run static checks**

Run:

```bash
npx tsc --noEmit
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
```

Expected: TypeScript clean, all checks pass, all Rust tests pass.

- [ ] **Step 3: Restart the dev app from this branch**

Stop the existing `npm run tauri dev` process, start it again, and verify the MCP
bridge on port 9223:

```bash
npm run tauri dev
npm run probe -- --install
```

Expected: bridge connected and helpers installed.

- [ ] **Step 4: Run the focused probes**

Run:

```bash
npm run probe -- --with-workspace test/probes/right-sidebar-wikilinks.js
npm run probe -- --with-workspace --fixture default-document.md \
  test/probes/right-sidebar-citations.js
npm run probe -- --with-workspace test/probes/network-graph.js
npm run probe -- --with-workspace test/probes/wikilink-cmd-click.js
```

Expected: every probe passes.

- [ ] **Step 5: Run the performance check**

Add a probe assertion or focused measurement that indexes the 314 KB fixture
workspace and records:

- wall time for `noteIndex.ensure()`;
- number of calls to `parseMarkdown`;
- mounted editor block count before and after opening/closing the sidebar.

The number of full parses must not scale with workspace note count. Only the
current note may be parsed through remark.

- [ ] **Step 6: Run the complete suite**

Run:

```bash
npm run probe:all
```

Expected: every existing probe and the three new probes pass, with only the
document-dependent skips already reported by the harness.

- [ ] **Step 7: Update architecture documentation**

Add to `docs/ai-context.md` and `docs/structure.md`:

- Rust/TypeScript ownership of the note index;
- the two invalidation facts and current-note override;
- no right icon rail;
- status-bar note-view controls;
- Cytoscape overlay and graph rules;
- the three new probes.

Add the note-index and graph modules to the layer map in
`docs/architecture.md`.

- [ ] **Step 8: Final verification and commit**

Run:

```bash
npx tsc --noEmit
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
npm run probe:all
```

Expected: all commands exit `0`.

Commit:

```bash
git add src/main.ts src/ui/content_shell.ts docs test/README.md \
  docs/testing.md test/probes
git commit -m "feat: connect note views and workspace graph"
```

