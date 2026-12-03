/**
 * The live note-index service: one cached workspace snapshot, the resolved graph,
 * and the current note's full-parse facts kept fresh as the reader edits.
 *
 * Example: the sidebar reads `links()` for the current note's resolved and
 * unresolved targets, and the graph overlay reads `ensure()` for the whole
 * workspace; both update after an edit because the service re-parses only the
 * current note and emits `note_index_changed`.
 *
 * May import: the note-index seam and rules, the document manager, the config and
 * session, and the event bus. Upholds: the workspace is scanned once by Rust and
 * only the current note is parsed through remark; every change is announced as
 * `note_index_changed`.
 */

import { readWorkspaceNoteSources } from '../../api/note_index';
import type {
  CurrentNoteLinks,
  CurrentNoteSource,
  WorkspaceGraph,
  WorkspaceNoteSnapshot
} from '../../contracts';
import { configManager } from '../config_manager';
import { documentManager } from '../documents';
import {
  DOCUMENT_CATALOGUE_CHANGED,
  DOCUMENT_CHANGED,
  NOTE_INDEX_CHANGED,
  eventManager
} from '../events';
import { DOCUMENT_SESSION_CHANGED, documentSession } from '../session';
import { WORKSPACE_CHANGED } from '../workspace';
import { extractCurrentNoteFacts, type CurrentNoteFacts } from './current';
import { buildWorkspaceGraph, currentNoteLinks } from './graph';

/** How long after a committed edit the current note's facts are re-parsed. */
const REFRESH_DELAY_MS = 80;

/**
 * Caches the Rust workspace snapshot and the graph derived from it, and keeps the
 * current note's live facts (its own parse) in step with the editor.
 */
class NoteIndex {
  private snapshot: WorkspaceNoteSnapshot | null = null;
  private graph: WorkspaceGraph | null = null;
  private resolveMap: Map<string, string | null> | null = null;
  private currentFacts: CurrentNoteFacts | null = null;
  /** The editor's latest committed text, kept until the session announces its own change. */
  private overrideText: string | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private loadPromise: Promise<WorkspaceGraph> | null = null;

  constructor() {
    // A file made, renamed, moved or deleted means the snapshot no longer names the
    // same workspace; the catalogue fact is one signal every file-changing path shares.
    void eventManager.on(DOCUMENT_CATALOGUE_CHANGED, () => this.invalidate());
    void eventManager.on(WORKSPACE_CHANGED, () => this.invalidate());
    // The committed text is the one truth an edit produces: read it from the event
    // rather than depending on the session's own document-change listener ordering.
    void eventManager.on(DOCUMENT_CHANGED, (event) => {
      this.overrideText = event.payload.text;
      this.scheduleRefresh();
    });
    // The current document changed (opened, moved, restored): its path, title and text
    // all come from the session again, so the override yields to it.
    void eventManager.on(DOCUMENT_SESSION_CHANGED, () => {
      this.overrideText = null;
      this.scheduleRefresh();
    });
  }

  /**
   * Loads the workspace snapshot once and returns the derived graph, cached afterwards.
   *
   * Example: `await noteIndex.ensure()` answers the graph overlay without re-reading
   * the workspace, and a later edit updates the cached graph through the event bus.
   */
  async ensure(): Promise<WorkspaceGraph> {
    if (this.graph) {
      return this.graph;
    }
    if (!this.loadPromise) {
      this.loadPromise = this.load().finally(() => {
        this.loadPromise = null;
      });
    }
    return this.loadPromise;
  }

  /**
   * The current note's live links: the editor's text overrides the on-disk record,
   * so unsaved outgoing links and unresolved targets appear immediately.
   */
  links(): CurrentNoteLinks {
    return this.projectLinks(this.graph, this.currentSource());
  }

  /**
   * The current note's links as the workspace snapshot holds them on disk, without the
   * live editor override. The sidebar reads `links()`; this is the saved-state answer.
   */
  allLinks(): CurrentNoteLinks {
    if (!this.snapshot) {
      return { outgoing: [], incoming: [], unresolved: [] };
    }
    const document = documentSession.current();
    const disk = document?.path
      ? this.snapshot.notes.find((note) => note.path === document.path) ?? null
      : null;
    const diskSource: CurrentNoteSource = {
      path: document?.path ?? null,
      title: disk?.title ?? document?.title ?? '',
      outgoing: disk?.outgoing ?? []
    };
    const diskGraph = buildWorkspaceGraph(this.snapshot, diskSource, (target) =>
      this.resolveMap?.get(target) ?? null
    );
    return this.projectLinks(diskGraph, diskSource);
  }

  /** The current note's citation sources, in the order the parser found them. */
  citationSources(): readonly string[] {
    return this.currentFacts?.citationSources ?? [];
  }

  /**
   * The workspace snapshot is no longer trustworthy: drop the cached graph and resolve
   * table, and tell every derived view. Nothing is re-read now — the next `ensure()`
   * reads the disk again.
   */
  invalidate(): void {
    const hadSnapshot = this.snapshot !== null;
    this.clearRefreshTimer();
    this.snapshot = null;
    this.graph = null;
    this.resolveMap = null;
    this.currentFacts = null;
    this.loadPromise = null;
    if (hadSnapshot) {
      void eventManager.emit(NOTE_INDEX_CHANGED);
    }
  }

  private async load(): Promise<WorkspaceGraph> {
    const workspace = configManager.get()?.workspace;
    const snapshot: WorkspaceNoteSnapshot = workspace
      ? await readWorkspaceNoteSources(workspace)
      : { notes: [], skipped: 0 };
    this.snapshot = snapshot;
    const facts = extractCurrentNoteFacts(
      this.overrideText ?? documentSession.current()?.content ?? ''
    );
    this.currentFacts = facts;
    this.resolveMap = await this.resolveTargets(snapshot, facts.outgoing);
    const graph = buildWorkspaceGraph(snapshot, this.currentSource(), (target) =>
      this.resolveMap!.get(target) ?? null
    );
    this.graph = graph;
    void eventManager.emit(NOTE_INDEX_CHANGED);
    return graph;
  }

  private async refreshCurrentFacts(): Promise<void> {
    if (!this.snapshot) {
      return;
    }
    const text = this.overrideText ?? documentSession.current()?.content ?? '';
    const facts = extractCurrentNoteFacts(text);
    this.currentFacts = facts;
    this.resolveMap ??= new Map<string, string | null>();
    for (const target of facts.outgoing) {
      if (!this.resolveMap.has(target)) {
        this.resolveMap.set(target, await documentManager.resolve(target));
      }
    }
    const graph = buildWorkspaceGraph(this.snapshot, this.currentSource(), (target) =>
      this.resolveMap!.get(target) ?? null
    );
    this.graph = graph;
    void eventManager.emit(NOTE_INDEX_CHANGED);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refreshCurrentFacts();
    }, REFRESH_DELAY_MS);
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private currentSource(): CurrentNoteSource {
    const document = documentSession.current();
    return {
      path: document?.path ?? null,
      title: document?.title ?? '',
      outgoing: this.currentFacts?.outgoing ?? []
    };
  }

  private async resolveTargets(
    snapshot: WorkspaceNoteSnapshot,
    currentOutgoing: readonly string[]
  ): Promise<Map<string, string | null>> {
    const targets = new Set<string>();
    for (const note of snapshot.notes) {
      for (const target of note.outgoing) {
        targets.add(target);
      }
    }
    for (const target of currentOutgoing) {
      targets.add(target);
    }
    const resolved = new Map<string, string | null>();
    for (const target of targets) {
      resolved.set(target, await documentManager.resolve(target));
    }
    return resolved;
  }

  private projectLinks(
    graph: WorkspaceGraph | null,
    current: CurrentNoteSource
  ): CurrentNoteLinks {
    if (!graph) {
      return { outgoing: [], incoming: [], unresolved: [] };
    }
    return currentNoteLinks(graph, graph.currentId, current, (target) =>
      this.resolveMap?.get(target) ?? null
    );
  }
}

/** The app-wide note-index singleton. */
export const noteIndex = new NoteIndex();
