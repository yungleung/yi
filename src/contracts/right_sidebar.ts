/**
 * Cross-layer contracts for the right sidebar's selected view and visibility.
 *
 * Example: navigation shows `wikilinks` into the shell and announces
 * `{ view: 'wikilinks', visible: true }`; the status-bar controls read that same
 * neutral shape to light the active button.
 *
 * May import: nothing. Upholds: the right-sidebar vocabulary has one home shared by
 * the shell, the status controls and the typed event contract.
 */

/** The one view the right sidebar can load, or null while it is closed. */
export type RightSidebarViewName = 'wikilinks' | 'citations';

/** The right sidebar's loaded view and whether its shell is on screen. */
export interface RightSidebarState {
  readonly view: RightSidebarViewName | null;
  readonly visible: boolean;
}

/** The input `view:showRightSidebar` accepts: a named view, or null to close. */
export interface ShowRightSidebarInput {
  readonly view: RightSidebarViewName | null;
}
