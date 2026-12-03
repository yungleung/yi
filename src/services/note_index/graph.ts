/**
 * Pure workspace-graph rules: resolve wikilink targets, deduplicate edges,
 * count links, and project the current note's outgoing/incoming/unresolved rows.
 *
 * Example: a note linking to itself and another note yields one self edge,
 * one cross edge, and one incoming count for the linked note.
 *
 * May import: note-index contracts only. Upholds: the same resolver and edge
 * rules answer for the right sidebar and the graph overlay.
 */

import type {
  CurrentNoteLinks,
  CurrentNoteSource,
  WorkspaceGraph,
  WorkspaceGraphEdge,
  WorkspaceGraphNode,
  WorkspaceNoteSnapshot
} from '../../contracts';

/**
 * Builds the resolved whole-workspace graph.
 *
 * `resolve` turns a raw wikilink target into an absolute note path, or null.
 */
export function buildWorkspaceGraph(
  snapshot: WorkspaceNoteSnapshot,
  current: CurrentNoteSource | null,
  resolve: (target: string) => string | null
): WorkspaceGraph {
  const notes = new Map(snapshot.notes.map((note) => [note.path, { ...note, outgoing: [...note.outgoing] }] as const));
  const currentPath = current?.path ?? null;
  if (current && currentPath !== null && notes.has(currentPath)) {
    notes.set(currentPath, {
      path: currentPath,
      target: notes.get(currentPath)!.target,
      title: current.title,
      outgoing: [...current.outgoing]
    });
  }

  const edges = new Map<string, WorkspaceGraphEdge>();
  for (const note of notes.values()) {
    for (const rawTarget of note.outgoing) {
      const target = resolve(rawTarget);
      if (target === null || !notes.has(target)) {
        continue;
      }
      const key = `${note.path}\0${target}`;
      if (!edges.has(key)) {
        edges.set(key, { source: note.path, target, rawTarget });
      }
    }
  }

  const edgeList = [...edges.values()].sort(
    (left, right) => left.source.localeCompare(right.source) || left.target.localeCompare(right.target)
  );
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  for (const edge of edgeList) {
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
  }

  const nodes: WorkspaceGraphNode[] = [...notes.values()]
    .map((note) => ({
      id: note.path,
      target: note.target,
      title: note.title,
      incoming: incoming.get(note.path) ?? 0,
      outgoing: outgoing.get(note.path) ?? 0
    }))
    .sort((left, right) => left.id.localeCompare(right.id));

  return {
    nodes,
    edges: edgeList,
    skipped: snapshot.skipped,
    currentId: currentPath !== null && notes.has(currentPath) ? currentPath : null
  };
}

/**
 * Splits the current note's link facts into resolved rows and unresolved targets.
 */
export function currentNoteLinks(
  graph: WorkspaceGraph,
  currentId: string | null,
  current: CurrentNoteSource | null,
  resolve: (target: string) => string | null
): CurrentNoteLinks {
  if (currentId === null || current === null) {
    return { outgoing: [], incoming: [], unresolved: [] };
  }

  const byPath = new Map(graph.nodes.map((node) => [node.id, node]));
  const currentEdges = new Map(
    graph.edges
      .filter((edge) => edge.source === currentId)
      .map((edge) => [edge.target, edge])
  );
  const outgoing = [];
  const unresolved: string[] = [];
  for (const target of current.outgoing) {
    const resolvedPath = resolve(target);
    const edge = resolvedPath === null ? undefined : currentEdges.get(resolvedPath);
    if (edge) {
      const node = byPath.get(edge.target);
      if (node) {
        outgoing.push({ target, title: node.title, path: node.id });
        continue;
      }
    }
    if (!unresolved.includes(target)) {
      unresolved.push(target);
    }
  }

  const incoming = graph.edges
    .filter((edge) => edge.target === currentId && edge.source !== currentId)
    .map((edge) => {
      const node = byPath.get(edge.source);
      return { target: node?.target ?? edge.source, title: node?.title ?? edge.source, path: edge.source };
    })
    .sort((left, right) => left.target.localeCompare(right.target));

  return { outgoing, incoming, unresolved };
}
