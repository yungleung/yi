/**
 * The right-sidebar shell: one fixed-width pane holding the selected note view.
 *
 * Example: `show(wikilinksView)` opens the pane on `wikilinks`, while
 * `show(null)` hides it; the status-bar buttons read `state()` to stay lit.
 *
 * May import: the right-sidebar contract, the command runtime, the catalogue and
 * the component base. Upholds: the shell owns width, visibility and the header,
 * and holds only the displayed view.
 */

import { runCommand } from '../../commands/runtime';
import type { RightSidebarState, RightSidebarViewName } from '../../contracts';
import { t } from '../../services/i18n';
import { BaseComponent } from '../component';

/** A component the right-sidebar shell can mount as its sole visible view. */
export interface RightSidebarView {
  readonly id: RightSidebarViewName;
  readonly element: HTMLElement;
  activate?(): void;
  deactivate?(): void;
}

export class RightSidebarShell extends BaseComponent {
  private readonly content: HTMLDivElement;
  private readonly title: HTMLElement;
  private current: RightSidebarView | null = null;
  private visible = false;

  constructor() {
    super('aside', [
      'hidden',
      'flex',
      'w-80',
      'shrink-0',
      'flex-col',
      'border-l',
      'border-base-300',
      'bg-base-200'
    ]);
    this.element.setAttribute('data-right-sidebar', 'true');

    const header = document.createElement('header');
    header.className = 'flex shrink-0 items-center justify-between gap-2 border-b border-base-300 px-3 py-2';

    this.title = document.createElement('h2');
    this.title.className = 'truncate text-sm font-medium';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'btn btn-ghost btn-xs';
    close.textContent = '✕';
    close.title = t('rightSidebar.close');
    close.setAttribute('aria-label', t('rightSidebar.close'));
    // Closing is a request, not shell state: it travels the command runtime, which
    // the navigation owner answers by hiding the shell and announcing the fact.
    close.addEventListener('click', () => {
      runCommand('view:showRightSidebar', { view: null }, 'toolbar');
    });

    header.append(this.title, close);

    this.content = document.createElement('div');
    this.content.className = 'min-h-0 flex-1 overflow-auto';
    this.content.setAttribute('data-right-sidebar-content', 'true');

    this.element.append(header, this.content);
  }

  /** Shows a view, or hides the pane when null is given. */
  show(view: RightSidebarView | null): void {
    if (view === null) {
      this.current?.deactivate?.();
      this.current = null;
      this.visible = false;
      this.content.replaceChildren();
      this.element.classList.add('hidden');
      return;
    }
    this.visible = true;
    this.element.classList.remove('hidden');
    if (this.current !== view) {
      this.current?.deactivate?.();
      this.current = view;
      this.content.replaceChildren(view.element);
      view.activate?.();
    }
    this.title.textContent = t(`noteView.${view.id}`);
  }

  /** The pane's authoritative state, announced by the navigation owner. */
  state(): RightSidebarState {
    return { view: this.current?.id ?? null, visible: this.visible };
  }
}
