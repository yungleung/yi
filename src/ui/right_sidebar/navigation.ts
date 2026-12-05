/**
 * Chooses and mounts the one right-sidebar view currently on screen, or closes it.
 *
 * Example: `plan('wikilinks')` opens that view, `plan(null)` closes the pane, and
 * `plan('wikilinks')` again closes it; every change announces `right_sidebar_changed`.
 *
 * May import: the right-sidebar contract, the shell, the view contract and the typed
 * event bus. Upholds: the navigation owner changes the shell; chrome controls only
 * request commands and listen to facts.
 */

import type { RightSidebarViewName } from '../../contracts';
import { RIGHT_SIDEBAR_CHANGED, eventManager } from '../../services/events';
import { type RightSidebarShell, type RightSidebarView } from './shell';

/** The two independently implemented views the shell can load. */
export interface RightSidebarViews {
  readonly wikilinks: RightSidebarView;
  readonly citations: RightSidebarView;
}

export class RightSidebarNavigation {
  private current: RightSidebarViewName | null = null;

  constructor(
    private readonly shell: RightSidebarShell,
    private readonly views: RightSidebarViews
  ) {}

  /** Shows a view, or closes the pane when the same view or null is asked for. */
  plan(view: RightSidebarViewName | null): void {
    if (view === null || view === this.current) {
      this.close();
      return;
    }
    this.current = view;
    this.shell.show(this.views[view]);
    this.announce();
  }

  /** Closes the pane without changing what a later open will show. */
  close(): void {
    this.current = null;
    this.shell.show(null);
    this.announce();
  }

  private announce(): void {
    void eventManager.emit(RIGHT_SIDEBAR_CHANGED, this.shell.state());
  }
}
