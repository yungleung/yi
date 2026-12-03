/**
 * The status-bar controls for the right-sidebar note views and the network graph.
 *
 * Example: Wikilinks and Citations open their right-sidebar view and light the
 * active button; Network graph always opens the standalone overlay.
 *
 * May import: the command runtime, the typed event bus, the catalogue, the component
 * base and the status-bar sizing rule. Upholds: the buttons request commands and read
 * the `right_sidebar_changed` fact; there is no right icon rail.
 */

import { runCommand } from '../../commands/runtime';
import type { RightSidebarState } from '../../contracts';
import { RIGHT_SIDEBAR_CHANGED, eventManager } from '../../services/events';
import { t } from '../../services/i18n';
import { BaseComponent } from '../component';
import { STATUS_BUTTON } from './button';

const WIKILINKS_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="none"/><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M10 14a5 5 0 0 0 7.07 0l2-2a5 5 0 0 0-7.07-7.07l-1.1 1.1"/><path d="M14 10a5 5 0 0 0-7.07 0l-2 2a5 5 0 0 0 7.07 7.07l1.1-1.1"/></g></svg>';
const CITATIONS_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="none"/><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></g></svg>';
const NETWORK_GRAPH_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="none"/><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6.8 7.5l4.4 8.6M17.2 7.5l-4.4 8.6"/></g></svg>';

export class NoteViewStatus extends BaseComponent {
  private readonly wikilinks: HTMLButtonElement;
  private readonly citations: HTMLButtonElement;
  private readonly graph: HTMLButtonElement;

  constructor() {
    super('div', ['flex', 'items-center', 'gap-1']);
    this.element.setAttribute('data-note-views', 'true');

    this.wikilinks = this.makeButton('wikilinks', WIKILINKS_ICON, t('noteView.wikilinks'), () => {
      runCommand('view:showRightSidebar', { view: 'wikilinks' }, 'toolbar');
    });
    this.citations = this.makeButton('citations', CITATIONS_ICON, t('noteView.citations'), () => {
      runCommand('view:showRightSidebar', { view: 'citations' }, 'toolbar');
    });
    this.graph = this.makeButton('graph', NETWORK_GRAPH_ICON, t('noteView.graph'), () => {
      runCommand('view:showNetworkGraph', null, 'toolbar');
    });

    this.element.append(this.wikilinks, this.citations, this.graph);
    void eventManager.on(RIGHT_SIDEBAR_CHANGED, (event) => {
      this.renderActive(event.payload);
    });
    this.renderActive({ view: null, visible: false });
  }

  private makeButton(
    view: 'wikilinks' | 'citations' | 'graph',
    icon: string,
    label: string,
    onClick: () => void
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn btn-ghost ${STATUS_BUTTON}`;
    button.innerHTML = icon;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('data-note-view', view);
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener('click', onClick);
    return button;
  }

  private renderActive(state: RightSidebarState): void {
    const active = (view: 'wikilinks' | 'citations') =>
      state.visible && state.view === view;
    for (const [view, button] of [
      ['wikilinks', this.wikilinks],
      ['citations', this.citations]
    ] as const) {
      button.classList.toggle('btn-active', active(view));
      button.setAttribute('aria-pressed', String(active(view)));
    }
  }
}
