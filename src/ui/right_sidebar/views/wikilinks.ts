/**
 * The Wikilinks right-sidebar view: the current note's outgoing, incoming and
 * unresolved links, read live from the note index.
 *
 * Example: `[[B]]` in the open note appears under Outgoing as B's title, the
 * note that links here appears under Incoming, and a target no note answers
 * appears under Unresolved with its raw spelling.
 *
 * May import: the note-index service, the document session, the typed event bus,
 * the catalogue, the component base and the shared sidebar section. Upholds: one
 * view that renders from `noteIndex.links()` only on `note_index_changed`, never
 * walking the workspace itself.
 */

import { BaseComponent } from '../../component';
import type { CurrentNoteLinks } from '../../../contracts';
import { eventManager, NOTE_INDEX_CHANGED } from '../../../services/events';
import { t } from '../../../services/i18n';
import { MESSAGE_EVENT } from '../../../services/messages';
import { noteIndex } from '../../../services/note_index';
import { documentSession } from '../../../services/session';
import { SidebarSection } from '../../sidebar_section';
import type { RightSidebarView } from '../shell';

/** One titled section and the list the view renders its rows into. */
interface LinkSection {
  readonly section: SidebarSection;
  readonly list: HTMLDivElement;
}

/** A resolved link row: the target as written, and the note it names. */
interface ResolvedRow {
  readonly target: string;
  readonly title: string;
  readonly path: string;
}

export class WikilinksView extends BaseComponent implements RightSidebarView {
  readonly id = 'wikilinks' as const;

  private readonly outgoing: LinkSection;
  private readonly incoming: LinkSection;
  private readonly unresolved: LinkSection;
  private readonly status: HTMLDivElement;
  private skipped = 0;
  private error: string | null = null;
  private loading = false;

  constructor() {
    super('div', ['flex', 'flex-col', 'gap-1', 'p-2', 'min-h-0']);
    this.element.setAttribute('data-right-sidebar-view', 'wikilinks');

    this.status = document.createElement('div');
    this.status.className = 'hidden px-2 text-xs opacity-70';
    this.status.setAttribute('data-right-sidebar-status', 'true');

    this.outgoing = this.makeSection(t('rightSidebar.outgoing'));
    this.incoming = this.makeSection(t('rightSidebar.incoming'));
    this.unresolved = this.makeSection(t('rightSidebar.unresolved'));

    this.element.append(
      this.status,
      this.outgoing.section.element,
      this.incoming.section.element,
      this.unresolved.section.element
    );

    void eventManager.on(NOTE_INDEX_CHANGED, () => void this.refresh());
  }

  /** The shell just mounted this view: load the index once and draw it. */
  activate(): void {
    void this.refresh();
  }

  /** Ensures the index is current, then re-renders from the live link facts. */
  private async refresh(): Promise<void> {
    if (this.loading) {
      return;
    }
    this.loading = true;
    try {
      const graph = await noteIndex.ensure();
      this.skipped = graph.skipped;
      this.error = null;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.loading = false;
      this.render();
    }
  }

  /** Draws the load failure, the skipped-note status, and the three sections. */
  private render(): void {
    const failed = this.error !== null;
    for (const { section } of [this.outgoing, this.incoming, this.unresolved]) {
      section.element.classList.toggle('hidden', failed);
    }
    this.status.replaceChildren();
    if (failed) {
      this.status.classList.remove('hidden');
      const message = document.createElement('p');
      message.textContent = t('rightSidebar.loadFailed', { message: this.error ?? '' });
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-ghost btn-xs';
      retry.textContent = t('rightSidebar.retry');
      retry.addEventListener('click', () => void this.refresh());
      this.status.append(message, retry);
      return;
    }
    if (this.skipped > 0) {
      this.status.classList.remove('hidden');
      this.status.textContent = t('rightSidebar.skipped', { count: this.skipped });
    } else {
      this.status.classList.add('hidden');
    }
    this.renderLinks(noteIndex.links());
  }

  private renderLinks(links: CurrentNoteLinks): void {
    this.renderResolved(this.outgoing, t('rightSidebar.outgoing.empty'), links.outgoing);
    this.renderResolved(this.incoming, t('rightSidebar.incoming.empty'), links.incoming);
    this.renderUnresolved(links.unresolved);
  }

  private renderResolved(
    target: LinkSection,
    emptyText: string,
    rows: readonly ResolvedRow[]
  ): void {
    target.list.replaceChildren();
    if (rows.length === 0) {
      target.list.append(this.emptyRow(emptyText));
      return;
    }
    for (const row of rows) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className =
        'btn btn-ghost btn-xs w-full min-w-0 justify-start truncate px-2 text-left text-xs font-normal';
      button.textContent = row.title;
      button.title = row.title;
      button.setAttribute('data-link-target', row.target);
      button.setAttribute('data-link-path', row.path);
      button.addEventListener('click', () => this.open(row.path));
      target.list.append(button);
    }
  }

  private renderUnresolved(rows: readonly string[]): void {
    this.unresolved.list.replaceChildren();
    if (rows.length === 0) {
      this.unresolved.list.append(this.emptyRow(t('rightSidebar.unresolved.empty')));
      return;
    }
    for (const target of rows) {
      const row = document.createElement('div');
      row.className = 'truncate px-2 py-0.5 text-xs leading-5 opacity-80';
      row.textContent = target;
      row.title = target;
      row.setAttribute('data-unresolved', target);
      this.unresolved.list.append(row);
    }
  }

  private makeSection(title: string): LinkSection {
    const section = new SidebarSection(title);
    const list = document.createElement('div');
    list.className = 'flex flex-col gap-0';
    list.setAttribute('data-link-list', 'true');
    section.addContent(list);
    return { section, list };
  }

  private emptyRow(text: string): HTMLElement {
    const row = document.createElement('p');
    row.className = 'px-2 py-0.5 text-xs opacity-70';
    row.textContent = text;
    return row;
  }

  /** Opens the note a resolved row names, through the session's own path. */
  private open(path: string): void {
    void documentSession.openPath(path).catch((error) => {
      void eventManager.emit(MESSAGE_EVENT, {
        text: error instanceof Error ? error.message : String(error)
      });
    });
  }
}
