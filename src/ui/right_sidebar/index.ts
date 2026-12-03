/**
 * The right-sidebar presentation domain.
 *
 * Example: the shell mounts the selected Wikilinks or Citations view, the
 * navigation owner decides what is shown, and the status-bar buttons request
 * views through the command runtime.
 *
 * May import: the shell, navigation and command siblings. Upholds: one public
 * entrypoint for the panel, its state owner and its command registration.
 */

export { RightSidebarShell } from './shell';
export type { RightSidebarView } from './shell';
export { RightSidebarNavigation } from './navigation';
export type { RightSidebarViews } from './navigation';
export { registerRightSidebarCommands } from './commands';
export { CitationsView } from './views/citations';
export { WikilinksView } from './views/wikilinks';
