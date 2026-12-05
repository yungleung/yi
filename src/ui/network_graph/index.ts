/**
 * The workspace network-graph presentation domain.
 *
 * Example: the status-bar Network graph control runs
 * `view:showNetworkGraph`, which opens `networkGraphOverlay`.
 *
 * May import: the overlay and icon siblings. Upholds: one public entrypoint for
 * the graph overlay and its shared glyph.
 */

export { NetworkGraphOverlay, networkGraphOverlay } from './overlay';
export { NETWORK_GRAPH_ICON } from './icon';
