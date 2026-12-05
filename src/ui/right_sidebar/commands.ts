/**
 * Registers the right-sidebar and network-graph commands.
 *
 * Example: the status-bar Wikilinks button requests `view:showRightSidebar` with
 * `{ view: 'wikilinks' }`, and Network graph requests `view:showNetworkGraph`; both
 * reach this one navigation owner.
 *
 * May import: the command runtime and the right-sidebar navigation owner. Upholds:
 * status-bar and future MCP triggers reach the panel through the app command path.
 */

import { registerCommand } from '../../commands/runtime';
import type { RightSidebarNavigation } from './navigation';

/** Wires the two view commands to the navigation owner and the graph opener. */
export function registerRightSidebarCommands(
  navigation: RightSidebarNavigation,
  openGraph: () => void
): void {
  registerCommand({
    id: 'view:showRightSidebar',
    run: (input) => {
      navigation.plan(input.view);
      return null;
    }
  });
  registerCommand({
    id: 'view:showNetworkGraph',
    run: () => {
      openGraph();
      return null;
    }
  });
}
