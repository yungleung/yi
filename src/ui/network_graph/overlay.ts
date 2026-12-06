/**
 * The large whole-workspace network overlay, rendered with Cytoscape.
 *
 * Example: the status bar's Network graph control opens the graph, the current
 * note is emphasized, hovering a node shows its title and link counts, and
 * clicking a node opens that note and closes the overlay.
 *
 * May import: Cytoscape, graph/note-index contracts, the note-index and session
 * services, the event bus, the catalogue, messages, and the floating-surface
 * base. Upholds: the graph reads the cached note-index graph, never a workspace
 * file, and its hover text never includes a path.
 */

import cytoscape, {
  type Core,
  type ElementDefinition,
  type EventObject,
  type NodeSingular,
  type StylesheetCSS
} from 'cytoscape';
import type { WorkspaceGraph } from '../../contracts';
import {
  NOTE_INDEX_CHANGED,
  eventManager
} from '../../services/events';
import { t } from '../../services/i18n';
import { MESSAGE_EVENT } from '../../services/messages';
import { noteIndex } from '../../services/note_index';
import {
  DOCUMENT_SESSION_CHANGED,
  documentSession
} from '../../services/session';
import { FloatingSurface } from '../floating';
import { srgbColor } from './colors';

/** Space kept between the graph's labels and the edge of its canvas. */
const GRAPH_PADDING = 32;

/** The theme colours the graph canvas reads. */
interface ThemeColors {
  readonly base100: string;
  readonly base200: string;
  readonly baseContent: string;
  readonly primary: string;
}

function themeColors(): ThemeColors {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string): string => style.getPropertyValue(name).trim();
  return {
    base100: srgbColor(read('--color-base-100') || '#ffffff'),
    base200: srgbColor(read('--color-base-200') || '#e5e7eb'),
    baseContent: srgbColor(read('--color-base-content') || '#1f2937'),
    primary: srgbColor(read('--color-primary') || '#4f46e5')
  };
}

function graphStyle(): StylesheetCSS[] {
  const colors = themeColors();
  return [
    {
      selector: 'node',
      css: {
        'background-color': colors.base200,
        'border-color': colors.baseContent,
        'border-width': 1,
        color: colors.baseContent,
        label: 'data(label)',
        'font-size': 10,
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 5,
        'text-max-width': '140px',
        'text-wrap': 'ellipsis',
        'text-background-color': colors.base100,
        'text-background-opacity': 0.9,
        'text-background-padding': '2px',
        width: 26,
        height: 26
      }
    },
    {
      selector: 'node.current',
      css: {
        'background-color': colors.primary,
        // The label sits below the node, on the canvas rather than inside the
        // primary fill. Keep it in the page's content colour so it stays legible.
        color: colors.baseContent,
        'border-color': colors.primary,
        'border-width': 3,
        width: 38,
        height: 38,
        'underlay-color': colors.primary,
        'underlay-opacity': 0.2,
        'underlay-padding': 7
      }
    },
    {
      selector: 'edge',
      css: {
        width: 1.25,
        'line-color': colors.baseContent,
        'target-arrow-color': colors.baseContent,
        'target-arrow-shape': 'triangle',
        'curve-style': 'bezier',
        opacity: 0.5,
        'arrow-scale': 0.8
      }
    }
  ];
}

function elementForNode(node: WorkspaceGraph['nodes'][number], currentId: string | null): ElementDefinition {
  return {
    data: {
      id: node.id,
      label: node.title || node.target,
      title: node.title || node.target,
      incoming: node.incoming,
      outgoing: node.outgoing
    },
    classes: node.id === currentId ? 'current' : ''
  };
}

function elementForEdge(edge: WorkspaceGraph['edges'][number]): ElementDefinition {
  return {
    data: {
      id: `${edge.source}\0${edge.target}`,
      source: edge.source,
      target: edge.target
    }
  };
}

/**
 * Expands the settled force layout to the stage's aspect ratio before fitting it.
 *
 * Cose usually produces a roughly square graph, which leaves most of a wide
 * overlay empty. Scaling only the unused axis preserves label spacing while
 * making the fit use both dimensions. A 4-node square becomes canvas-shaped:
 * `□` in a 2:1 stage stretches horizontally to fill the width.
 */
function fitGraphToStage(core: Core): void {
  const usableWidth = core.width() - GRAPH_PADDING * 2;
  const usableHeight = core.height() - GRAPH_PADDING * 2;
  if (usableWidth <= 0 || usableHeight <= 0) {
    core.fit(undefined, GRAPH_PADDING);
    return;
  }

  const targetAspect = usableWidth / usableHeight;
  for (let pass = 0; pass < 4; pass += 1) {
    const box = core.elements().boundingBox({ includeLabels: true });
    if (box.w <= 0 || box.h <= 0) {
      break;
    }
    const graphAspect = box.w / box.h;
    if (Math.abs(graphAspect - targetAspect) / targetAspect < 0.005) {
      break;
    }
    const centre = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const xScale = graphAspect < targetAspect ? targetAspect / graphAspect : 1;
    const yScale = graphAspect > targetAspect ? graphAspect / targetAspect : 1;
    core.nodes().positions((node) => {
      const position = node.position();
      return {
        x: centre.x + (position.x - centre.x) * xScale,
        y: centre.y + (position.y - centre.y) * yScale
      };
    });
  }
  core.fit(undefined, GRAPH_PADDING);
}

export class NetworkGraphOverlay extends FloatingSurface {
  private readonly panel: HTMLDivElement;
  private readonly status: HTMLSpanElement;
  private readonly stage: HTMLDivElement;
  private readonly canvas: HTMLDivElement;
  private readonly message: HTMLDivElement;
  private readonly info: HTMLDivElement;
  private readonly retry: HTMLButtonElement;
  private core: Core | null = null;
  private loading = false;
  private generation = 0;

  constructor() {
    super([
      'fixed',
      'inset-0',
      'z-[71]',
      'flex',
      'items-center',
      'justify-center',
      'bg-black/30'
    ]);
    this.element.setAttribute('data-network-graph', 'true');

    this.panel = document.createElement('div');
    this.panel.className =
      'relative flex h-[min(52rem,90vh)] w-[min(82rem,94vw)] flex-col overflow-hidden rounded-lg border border-base-300 bg-base-100 shadow-xl';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');

    const header = document.createElement('header');
    header.className = 'flex shrink-0 items-center gap-2 border-b border-base-300 px-3 py-2';

    const title = document.createElement('h2');
    title.id = 'network-graph-title';
    title.className = 'text-sm font-medium';
    title.textContent = t('graph.title');
    this.panel.setAttribute('aria-labelledby', title.id);

    this.status = document.createElement('span');
    this.status.className = 'min-w-0 flex-1 truncate text-xs opacity-70';

    const zoomOut = this.control('−', t('graph.zoomOut'), 'data-graph-zoom-out', () => this.zoomBy(1 / 1.2));
    const zoomIn = this.control('+', t('graph.zoomIn'), 'data-graph-zoom-in', () => this.zoomBy(1.2));
    const fit = this.control('0', t('graph.fit'), 'data-graph-fit', () => this.fit());
    const close = this.control('✕', t('graph.close'), 'data-graph-close', () => this.close());

    header.append(title, this.status, zoomOut, zoomIn, fit, close);

    this.stage = document.createElement('div');
    this.stage.className = 'relative min-h-0 flex-1';

    this.canvas = document.createElement('div');
    this.canvas.className = 'h-full w-full';
    this.canvas.setAttribute('data-graph-canvas', 'true');

    this.message = document.createElement('div');
    this.message.className =
      'absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-base-content/70';
    this.message.setAttribute('data-graph-message', 'true');

    this.retry = document.createElement('button');
    this.retry.type = 'button';
    this.retry.className = 'btn btn-sm btn-ghost';
    this.retry.textContent = t('graph.retry');
    this.retry.hidden = true;
    this.retry.addEventListener('click', () => void this.loadGraph());

    this.info = document.createElement('div');
    this.info.className =
      'pointer-events-none absolute hidden max-w-72 rounded-md border border-base-300 bg-base-200 px-3 py-2 text-xs shadow-lg';
    this.info.setAttribute('data-graph-info', 'true');

    this.stage.append(this.canvas, this.message, this.info);
    this.panel.append(header, this.stage);
    this.element.append(this.panel);

    this.element.addEventListener('mousedown', (event) => {
      if (event.target === this.element) {
        this.close();
      }
    });
    void eventManager.on(NOTE_INDEX_CHANGED, () => void this.reloadIfOpen());
    void eventManager.on(DOCUMENT_SESSION_CHANGED, () => void this.reloadIfOpen());
    void eventManager.on('config_changed', () => {
      if (this.core) {
        this.core.style(graphStyle());
      }
    });
    document.addEventListener('keydown', (event) => this.handleKey(event));
  }

  /** Opens the overlay and loads the current note-index graph. */
  async open(): Promise<void> {
    super.open();
    this.element.classList.add('is-open');
    await this.loadGraph(true);
  }

  /** Hides the overlay and releases Cytoscape's canvas and listeners. */
  close(): void {
    this.generation += 1;
    this.core?.destroy();
    this.core = null;
    this.hideInfo();
    this.element.classList.remove('is-open');
    delete this.element.dataset.networkGraphStats;
    delete this.element.dataset.graphCurrentNode;
    delete this.element.dataset.graphZoom;
    super.close();
  }

  private control(
    text: string,
    label: string,
    dataAttribute: string,
    action: () => void
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-ghost btn-sm btn-square';
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute(dataAttribute, 'true');
    button.addEventListener('click', action);
    return button;
  }

  private async reloadIfOpen(): Promise<void> {
    if (this.isOpen()) {
      await this.loadGraph();
    }
  }

  private async loadGraph(force = false): Promise<void> {
    if (this.loading && !force) {
      return;
    }
    this.loading = true;
    const run = ++this.generation;
    this.setMessage(t('graph.loading'));
    try {
      const graph = await noteIndex.ensure();
      if (run !== this.generation || !this.isOpen()) {
        return;
      }
      this.renderGraph(graph);
    } catch (error) {
      if (run !== this.generation || !this.isOpen()) {
        return;
      }
      const reason = error instanceof Error ? error.message : String(error);
      this.setMessage(t('graph.failed', { message: reason }), true);
    } finally {
      this.loading = false;
    }
  }

  private renderGraph(graph: WorkspaceGraph): void {
    this.core?.destroy();
    this.core = null;
    this.hideInfo();

    this.element.dataset.networkGraphStats = `${graph.nodes.length}:${graph.edges.length}`;
    if (graph.currentId === null) {
      delete this.element.dataset.graphCurrentNode;
    } else {
      this.element.dataset.graphCurrentNode = graph.currentId;
    }

    const notices = [];
    if (graph.skipped > 0) {
      notices.push(t('graph.skipped', { count: graph.skipped }));
    }
    if (graph.currentId === null) {
      notices.push(t('graph.currentOutside'));
    }
    this.status.textContent = notices.join(' ');

    if (graph.nodes.length === 0) {
      this.setMessage(t('graph.empty'));
      this.element.dataset.graphZoom = '0';
      return;
    }

    this.message.hidden = true;
    this.retry.hidden = true;
    const elements: ElementDefinition[] = [
      ...graph.nodes.map((node) => elementForNode(node, graph.currentId)),
      ...graph.edges.map(elementForEdge)
    ];
    this.core = cytoscape({
      container: this.canvas,
      elements,
      layout: {
        name: 'cose',
        animate: false,
        fit: false,
        padding: GRAPH_PADDING,
        nodeDimensionsIncludeLabels: true,
        randomize: true,
        componentSpacing: 140,
        nodeRepulsion: 40000,
        nodeOverlap: 32,
        idealEdgeLength: 160,
        edgeElasticity: 200,
        gravity: 0.25,
        numIter: 1500
      },
      minZoom: 0.05,
      maxZoom: 4,
      wheelSensitivity: 0.2,
      style: graphStyle()
    });
    fitGraphToStage(this.core);
    this.core.on('tap', 'node', (event: EventObject) => {
      void this.openNode(event.target.id());
    });
    this.core.on('mouseover', 'node', (event: EventObject) => this.showInfo(event.target));
    this.core.on('mouseout', 'node', () => this.hideInfo());
    this.core.on('pan zoom', () => {
      this.hideInfo();
      this.updateZoom();
    });
    this.updateZoom();
  }

  private setMessage(text: string, failed = false): void {
    this.message.hidden = false;
    this.message.replaceChildren();
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    this.message.append(paragraph);
    this.retry.hidden = !failed;
    if (failed) {
      this.message.append(this.retry);
    }
  }

  private showInfo(node: NodeSingular): void {
    const text = t('graph.nodeInfo', {
      title: String(node.data('title')),
      incoming: String(node.data('incoming')),
      outgoing: String(node.data('outgoing'))
    });
    this.info.textContent = text;
    this.info.dataset.graphInfo = text;
    const position = node.renderedPosition();
    const left = Math.max(8, Math.min(position.x + 14, this.stage.clientWidth - this.info.offsetWidth - 8));
    const top = Math.max(8, Math.min(position.y + 14, this.stage.clientHeight - this.info.offsetHeight - 8));
    this.info.style.left = `${Math.round(left)}px`;
    this.info.style.top = `${Math.round(top)}px`;
    this.info.classList.remove('hidden');
  }

  private hideInfo(): void {
    this.info.classList.add('hidden');
    this.info.replaceChildren();
    this.info.dataset.graphInfo = '';
  }

  private zoomBy(factor: number): void {
    if (!this.core) {
      return;
    }
    this.core.zoom({
      level: this.core.zoom() * factor,
      renderedPosition: {
        x: this.core.width() / 2,
        y: this.core.height() / 2
      }
    });
    this.updateZoom();
  }

  private fit(): void {
    if (!this.core) {
      return;
    }
    this.core.fit(undefined, 36);
    this.element.dataset.graphFitCount = String(
      Number(this.element.dataset.graphFitCount ?? '0') + 1
    );
    this.updateZoom();
  }

  private updateZoom(): void {
    if (this.core) {
      this.element.dataset.graphZoom = this.core.zoom().toFixed(3);
    }
  }

  private async openNode(path: string): Promise<void> {
    try {
      await documentSession.openPath(path);
      this.close();
    } catch (error) {
      void eventManager.emit(MESSAGE_EVENT, {
        text: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private handleKey(event: KeyboardEvent): void {
    if (!this.isOpen() || event.isComposing) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLElement && target.matches('input, textarea, [contenteditable="true"]')) {
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      this.zoomBy(1.2);
    } else if (event.key === '-') {
      event.preventDefault();
      this.zoomBy(1 / 1.2);
    } else if (event.key === '0') {
      event.preventDefault();
      this.fit();
    }
  }

  protected mountForShow(): void {
    if (!this.element.isConnected) {
      document.body.append(this.element);
    }
  }

  protected placeForShow(): void {}
}

/** The app-wide workspace graph overlay. */
export const networkGraphOverlay = new NetworkGraphOverlay();
