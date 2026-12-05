/**
 * The Citations right-sidebar view: only the bibliography works the current note
 * cites, formatted in the configured CSL style.
 *
 * Example: a note citing `[@smith2020]` lists one entry, Smith (2020); a note
 * with no citations shows the empty state, and a cited key the library does not
 * hold is named below the list.
 *
 * May import: the note-index service, the bibliography, the typed event bus, the
 * catalogue and the component base. Upholds: one view that reads citation sources
 * from the note index and formats only those cited works, never listing the whole
 * library.
 */

import { BaseComponent } from '../../component';
import { bibliographyManager, CITATION_UPDATED } from '../../../services/bibliography';
import { eventManager, NOTE_INDEX_CHANGED } from '../../../services/events';
import { t } from '../../../services/i18n';
import { noteIndex } from '../../../services/note_index';
import type { RightSidebarView } from '../shell';

export class CitationsView extends BaseComponent implements RightSidebarView {
  readonly id = 'citations' as const;

  private readonly status: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private error: string | null = null;
  private loading = false;

  constructor() {
    super('div', ['flex', 'flex-col', 'gap-2', 'p-2', 'min-h-0']);
    this.element.setAttribute('data-right-sidebar-view', 'citations');

    this.status = document.createElement('div');
    this.status.className = 'hidden px-2 text-xs opacity-70';
    this.status.setAttribute('data-right-sidebar-status', 'true');

    this.body = document.createElement('div');
    this.body.className = 'flex flex-col gap-2';
    this.body.setAttribute('data-citations-body', 'true');

    this.element.append(this.status, this.body);

    void eventManager.on(NOTE_INDEX_CHANGED, () => void this.refresh());
    void eventManager.on(CITATION_UPDATED, () => void this.refresh());
  }

  /** The shell just mounted this view: load the index and draw the cited works. */
  activate(): void {
    void this.refresh();
  }

  /**
   * Re-derives the cited-only list. The previous list stays on screen while the
   * bibliography reloads: only a settled answer replaces it.
   */
  private async refresh(): Promise<void> {
    if (this.loading) {
      return;
    }
    this.loading = true;
    try {
      await noteIndex.ensure();
      this.error = null;
      const sources = noteIndex.citationSources();
      if (sources.length === 0) {
        this.renderNote(t('citations.empty'));
        return;
      }
      const loaded = await bibliographyManager.load();
      if (!loaded) {
        this.renderNote(t('citations.unavailable'));
        return;
      }
      const { report, entries } = bibliographyManager.citedReferences(sources);
      this.renderList(entries, report.missing);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.renderError();
    } finally {
      this.loading = false;
    }
  }

  private renderNote(text: string): void {
    this.status.classList.add('hidden');
    this.status.replaceChildren();
    this.body.replaceChildren();
    const note = document.createElement('p');
    note.className = 'px-1 py-1 text-xs opacity-70';
    note.setAttribute('data-citations-note', 'true');
    note.textContent = text;
    this.body.append(note);
  }

  private renderList(entries: readonly string[], missing: readonly string[]): void {
    this.status.classList.add('hidden');
    this.status.replaceChildren();
    this.body.replaceChildren();

    const list = document.createElement('ol');
    list.className = 'list-decimal flex flex-col gap-1 ps-6 text-sm';
    list.setAttribute('data-citations-list', 'true');
    for (const entry of entries) {
      const item = document.createElement('li');
      item.textContent = entry;
      list.append(item);
    }
    this.body.append(list);

    if (missing.length > 0) {
      const note = document.createElement('p');
      note.className = 'px-1 pt-1 text-xs opacity-70';
      note.setAttribute('data-citations-missing', 'true');
      note.textContent = t('citations.missing', { keys: missing.join(', ') });
      this.body.append(note);
    }
  }

  private renderError(): void {
    this.body.replaceChildren();
    this.status.classList.remove('hidden');
    this.status.replaceChildren();
    const message = document.createElement('p');
    message.textContent = t('rightSidebar.loadFailed', { message: this.error ?? '' });
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-ghost btn-xs';
    retry.textContent = t('rightSidebar.retry');
    retry.addEventListener('click', () => void this.refresh());
    this.status.append(message, retry);
  }
}
