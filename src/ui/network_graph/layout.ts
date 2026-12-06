/**
 * Positions the network graph across the available Cytoscape canvas.
 *
 * Example: four connected notes and four isolated notes settle in one force
 * field across the top, middle and bottom of the overlay instead of as narrow
 * component bands with unused space between them.
 *
 * May import: Cytoscape's core type. Upholds: layout owns temporary positioning
 * edges and removes them before the caller renders the authoritative graph.
 */

import type { Core } from 'cytoscape';

/** Space kept between the graph's labels and the edge of its canvas. */
const GRAPH_PADDING = 32;
const LABEL_GAP = 12;

/** Runs the force layout, then expands and separates it for the current canvas. */
export function layoutNetworkGraph(core: Core): void {
  joinComponentsForLayout(core);
  core
    .layout({
      name: 'cose',
      animate: false,
      fit: false,
      padding: GRAPH_PADDING,
      // Cose swaps label-included width and height internally, which packs
      // labels into narrow horizontal bands. Space the node centres instead.
      nodeDimensionsIncludeLabels: false,
      randomize: true,
      componentSpacing: 48,
      nodeRepulsion: 100000,
      nodeOverlap: 32,
      idealEdgeLength: 180,
      edgeElasticity: 240,
      gravity: 0.15,
      numIter: 1500
    })
    .run();
  core.remove('edge.layout-only');
  separateLabels(core);
  fitNetworkGraphToCanvas(core);
}

/**
 * Joins disconnected components with temporary invisible edges for the force layout.
 *
 * Cose otherwise row-packs components into narrow bands with empty space between
 * them. Once the components share one force simulation, the ties are removed:
 * `A B` and isolated `C` settle as one field instead of `AB` above a lone `C`.
 */
function joinComponentsForLayout(core: Core): void {
  const components = core.elements().components();
  if (components.length <= 1) {
    return;
  }
  const anchor = components
    .map((component) => component.nodes())
    .sort((left, right) => right.length - left.length)[0];
  const anchorNode = anchor[0];
  if (!anchorNode) {
    return;
  }
  for (const component of components) {
    const node = component.nodes()[0];
    if (!node || node.same(anchorNode)) {
      continue;
    }
    core.add({
      group: 'edges',
      data: {
        id: `__layout__${anchorNode.id()}__${node.id()}`,
        source: anchorNode.id(),
        target: node.id()
      },
      classes: 'layout-only'
    });
  }
}

/**
 * Moves node centres apart until their label rectangles no longer intersect.
 *
 * The force layout spaces circle bodies; a long title extends beyond its circle.
 * Example: two adjacent circles can be clear while `Alpha` and `Alphabet`
 * overlap, so this pass nudges only those two nodes apart before the final fit.
 */
function separateLabels(core: Core): void {
  const nodes = core.nodes();
  for (let pass = 0; pass < 12; pass += 1) {
    const boxes = nodes.map((node) => node.boundingBox({ includeLabels: true }));
    const moves = nodes.map(() => ({ x: 0, y: 0 }));
    let foundOverlap = false;
    for (let left = 0; left < boxes.length; left += 1) {
      for (let right = left + 1; right < boxes.length; right += 1) {
        const a = boxes[left];
        const b = boxes[right];
        const overlapX = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
        const overlapY = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        if (overlapX <= 0 || overlapY <= 0) {
          continue;
        }
        foundOverlap = true;
        if (overlapX < overlapY) {
          const distance = (overlapX + LABEL_GAP) / 2;
          const aIsLeft = (a.x1 + a.x2) / 2 <= (b.x1 + b.x2) / 2;
          moves[left].x -= aIsLeft ? distance : -distance;
          moves[right].x += aIsLeft ? distance : -distance;
        } else {
          const distance = (overlapY + LABEL_GAP) / 2;
          const aIsAbove = (a.y1 + a.y2) / 2 <= (b.y1 + b.y2) / 2;
          moves[left].y -= aIsAbove ? distance : -distance;
          moves[right].y += aIsAbove ? distance : -distance;
        }
      }
    }
    if (!foundOverlap) {
      return;
    }
    nodes.forEach((node, index) => {
      const position = node.position();
      node.position({
        x: position.x + moves[index].x,
        y: position.y + moves[index].y
      });
    });
  }
}

/**
 * Expands the settled force layout to the canvas's aspect ratio before fitting it.
 *
 * Cose usually produces a roughly square graph, which leaves most of a wide
 * overlay empty. Scaling only the unused axis preserves label spacing while
 * making the fit use both dimensions. A 4-node square becomes canvas-shaped:
 * `□` in a 2:1 stage stretches horizontally to fill the width.
 */
export function fitNetworkGraphToCanvas(core: Core): void {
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
