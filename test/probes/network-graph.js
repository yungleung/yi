/**
 * The whole-workspace graph overlay: four notes, five direct wikilink edges,
 * the current note emphasized, zoom controls, hover information without paths,
 * node navigation, and Escape dismissal.
 *
 * The probe builds its own workspace under the home directory and drives the
 * overlay through the same command the status-bar control names.
 *
 * @covers src/ui/network_graph/overlay.ts, src/ui/network_graph/layout.ts,
 *          src/services/note_index/graph.ts
 * @needs-workspace
 */
(async () => {
  const t = window.__t;
  const checks = [];
  const check = (name, actual, expected) =>
    checks.push({ name, actual, expected, pass: JSON.stringify(actual) === JSON.stringify(expected) });

  const files = await t.app('/src/api/files.ts');
  const session = await t.app('/src/services/session/index.ts');
  const graphModule = await t.app('/src/ui/network_graph/index.ts');
  const indexModule = await t.app('/src/services/note_index/index.ts');

  const home = await t.homeDir();
  const workspace = `${home}/yi-probe-network-graph`;
  const aPath = `${workspace}/A.md`;
  const bPath = `${workspace}/B.md`;
  const cPath = `${workspace}/C.md`;
  const dPath = `${workspace}/D.md`;
  const ePath = `${workspace}/E.md`;
  const fPath = `${workspace}/F.md`;
  const gPath = `${workspace}/G.md`;
  const hPath = `${workspace}/H.md`;
  const outsidePath = `${home}/yi-probe-network-graph-outside.md`;

  const overlay = () => document.querySelector('[data-network-graph]');
  const zoom = () => Number(overlay()?.dataset.graphZoom);
  const info = () => overlay()?.querySelector('[data-graph-info]');

  /** Polls `read` until `until` holds or the budget runs out, returning the last value. */
  const waitFor = async (read, until, budgetMs = 8000) => {
    const started = Date.now();
    let value = read();
    while (!until(value) && Date.now() - started < budgetMs) {
      await t.sleep(80);
      value = read();
    }
    return value;
  };

  /** Convert the theme's OKLCH token to the RGB channels Cytoscape can render. */
  const oklchChannels = (value) => {
    const match = /^oklch\(\s*(-?[\d.]+)(%?)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(value);
    if (!match) return null;
    const lightness = Number(match[1]) / (match[2] === '%' ? 100 : 1);
    const chroma = Number(match[3]);
    const hue = (Number(match[4]) * Math.PI) / 180;
    const a = chroma * Math.cos(hue);
    const b = chroma * Math.sin(hue);
    const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
    const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
    const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;
    const l = lPrime ** 3;
    const m = mPrime ** 3;
    const s = sPrime ** 3;
    const linear = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
    return linear.map((channel) => {
      const encoded =
        channel <= 0.0031308
          ? 12.92 * channel
          : 1.055 * Math.pow(Math.max(channel, 0), 1 / 2.4) - 0.055;
      return Math.round(Math.max(0, Math.min(1, encoded)) * 255);
    });
  };
  const rgbChannels = (value) => {
    const match = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(value);
    return match ? match.slice(1, 4).map(Number) : null;
  };

  const answerTheQuestion = () => {
    const prompt = document.querySelector('[data-prompt]');
    if (prompt && !prompt.classList.contains('hidden')) {
      document.querySelector('[data-prompt-yes]')?.click();
    }
  };

  const openPath = async (path) => {
    const opening = session.documentSession.openPath(path);
    await t.sleep(150);
    answerTheQuestion();
    await opening;
  };

  let previous = null;
  try {
    try {
      await files.deleteEntry(workspace);
    } catch {
      // A cut-off earlier run may have left its folder in place.
    }
    await files.createEntry(home, 'yi-probe-network-graph', false);
    await files.createEntry(workspace, 'A.md', true);
    await files.createEntry(workspace, 'B.md', true);
    await files.createEntry(workspace, 'C.md', true);
    await files.createEntry(workspace, 'D.md', true);
    await files.createEntry(workspace, 'E.md', true);
    await files.createEntry(workspace, 'F.md', true);
    await files.createEntry(workspace, 'G.md', true);
    await files.createEntry(workspace, 'H.md', true);
    await files.createEntry(home, 'yi-probe-network-graph-outside.md', true);
    await files.writeTextAtomically(aPath, '# Alpha\n\n[[B]] and [[C]]\n');
    await files.writeTextAtomically(bPath, '# Beta\n\n[[A]]\n');
    await files.writeTextAtomically(cPath, '# Gamma\n\n[[A]]\n');
    await files.writeTextAtomically(dPath, '# Delta\n\n[[C]]\n');
    await files.writeTextAtomically(ePath, '# Epsilon\n');
    await files.writeTextAtomically(fPath, '# Zeta\n');
    await files.writeTextAtomically(gPath, '# Eta\n');
    await files.writeTextAtomically(hPath, '# Theta\n');
    await files.writeTextAtomically(outsidePath, '# Outside\n');
    previous = await t.openWorkspace(workspace);

    await openPath(aPath);
    await waitFor(() => session.documentSession.current()?.path, (path) => path === aPath);
    indexModule.noteIndex.invalidate();
    await indexModule.noteIndex.ensure();
    await t.command('view:showNetworkGraph', null, 'toolbar');
    await waitFor(() => overlay()?.classList.contains('is-open'), Boolean);
    await waitFor(() => graphModule.networkGraphOverlay.core, Boolean);

    check('the overlay opens', overlay()?.classList.contains('is-open'), true);
    check('eight notes and five edges are drawn', overlay()?.dataset.networkGraphStats, '8:5');
    check('the current note is marked', overlay()?.dataset.graphCurrentNode, aPath);
    const panel = overlay()?.querySelector('[role="dialog"]');
    const panelBox = panel?.getBoundingClientRect();
    const canvasBox = overlay()?.querySelector('[data-graph-canvas]')?.getBoundingClientRect();
    check(
      'the graph is a large standalone panel inside the window',
      panelBox !== undefined &&
        panelBox.width >= window.innerWidth * 0.75 &&
        panelBox.height >= window.innerHeight * 0.7 &&
        panelBox.left >= 0 &&
        panelBox.right <= window.innerWidth &&
        panelBox.top >= 0 &&
        panelBox.bottom <= window.innerHeight,
      true
    );
    check(
      'the graph canvas has room to explore',
      canvasBox !== undefined && canvasBox.width > 500 && canvasBox.height > 300,
      true
    );
    check('the whole panel keeps workspace paths out of visible text', panel?.textContent?.includes(workspace), false);

    const cy = graphModule.networkGraphOverlay.core;
    check(
      'Cytoscape uses the canvas height after the overlay mounts',
      { width: cy.width(), height: cy.height() },
      { width: Math.round(canvasBox.width), height: Math.round(canvasBox.height) }
    );
    check('temporary layout ties are absent from the rendered graph', cy.edges().length, 5);
    check('the current node carries the emphasis class', cy.getElementById(aPath).hasClass('current'), true);
    const ordinaryBackground = cy.getElementById(bPath).style('background-color');
    const currentBackground = cy.getElementById(aPath).style('background-color');
    const ordinaryLabel = cy.getElementById(bPath).style('color');
    const currentLabel = cy.getElementById(aPath).style('color');
    const expectedPrimary = oklchChannels(
      getComputedStyle(document.documentElement).getPropertyValue('--color-primary')
    );
    check(
      'the current node uses the theme highlight color',
      JSON.stringify(rgbChannels(currentBackground)) === JSON.stringify(expectedPrimary) &&
        currentBackground !== ordinaryBackground,
      true
    );
    check(
      'the current node keeps its below-node label in the readable content color',
      currentLabel,
      ordinaryLabel
    );

    const labelBoxes = cy.nodes().map((node) => node.renderedBoundingBox({ includeLabels: true }));
    const overlappingLabels = [];
    for (let left = 0; left < labelBoxes.length; left += 1) {
      for (let right = left + 1; right < labelBoxes.length; right += 1) {
        const a = labelBoxes[left];
        const b = labelBoxes[right];
        if (a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1) {
          overlappingLabels.push([cy.nodes()[left].id(), cy.nodes()[right].id()]);
        }
      }
    }
    check('the layout keeps labels from overlapping', overlappingLabels, []);
    const occupiedVerticalBands = [false, false, false];
    for (const node of cy.nodes()) {
      const band = Math.max(0, Math.min(2, Math.floor((node.renderedPosition().y / cy.height()) * 3)));
      occupiedVerticalBands[band] = true;
    }
    check(
      'disconnected notes spread through the overlay height',
      occupiedVerticalBands,
      [true, true, true]
    );
    const graphBox = cy.elements().renderedBoundingBox({ includeLabels: true });
    const coverage = {
      width: graphBox.w / canvasBox.width,
      height: graphBox.h / canvasBox.height
    };
    checks.push({
      name: 'the graph fills the available canvas in both directions',
      actual: coverage,
      expected: { width: '> 0.85', height: '> 0.85' },
      pass: coverage.width > 0.85 && coverage.height > 0.85
    });

    const initialZoom = zoom();
    overlay().querySelector('[data-graph-zoom-out]').click();
    const zoomedOut = await waitFor(zoom, (value) => value < initialZoom);
    check('zoom out changes the graph scale', zoomedOut < initialZoom, true);
    overlay().querySelector('[data-graph-zoom-in]').click();
    const zoomedIn = await waitFor(zoom, (value) => value > zoomedOut);
    check('zoom in changes the graph scale', zoomedIn > zoomedOut, true);
    const fitBefore = Number(overlay()?.dataset.graphFitCount ?? '0');
    overlay().querySelector('[data-graph-fit]').click();
    const fitAfter = await waitFor(
      () => Number(overlay()?.dataset.graphFitCount ?? '0'),
      (value) => value > fitBefore
    );
    check('fit fits the graph to its content', fitAfter > fitBefore, true);

    cy.getElementById(dPath).emit('mouseover');
    const hover = await waitFor(
      () => info()?.dataset.graphInfo ?? '',
      (text) => text.includes('Delta')
    );
    check('hover shows the title and both counts', hover, 'Delta · 0 in · 1 out');
    check('hover never exposes the workspace path', hover.includes(workspace), false);

    cy.getElementById(dPath).emit('tap');
    await t.sleep(150);
    answerTheQuestion();
    await waitFor(() => session.documentSession.current()?.path, (path) => path === dPath);
    await waitFor(() => overlay()?.classList.contains('is-open'), (open) => open === false);
    check('clicking a node opens that note', session.documentSession.current()?.path, dPath);
    check('and the overlay closes', overlay()?.classList.contains('is-open'), false);

    await t.command('view:showNetworkGraph', null, 'toolbar');
    await waitFor(() => overlay()?.classList.contains('is-open'), Boolean);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => overlay()?.classList.contains('is-open'), (open) => open === false);
    check('Escape closes the overlay', overlay()?.classList.contains('is-open'), false);

    // Reopening while the first graph request is still in flight must start a
    // fresh load rather than returning from the old request's loading guard.
    const originalEnsure = indexModule.noteIndex.ensure;
    let releaseFirst;
    const firstLoad = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    indexModule.noteIndex.ensure = async () => {
      if (calls++ === 0) {
        await firstLoad;
      }
      return originalEnsure.call(indexModule.noteIndex);
    };
    try {
      await t.command('view:showNetworkGraph', null, 'toolbar');
      await waitFor(() => overlay()?.classList.contains('is-open'), Boolean);
      graphModule.networkGraphOverlay.close();
      await t.command('view:showNetworkGraph', null, 'toolbar');
      await waitFor(() => overlay()?.dataset.networkGraphStats, (stats) => stats === '8:5');
      check('reopening during the first load still renders the graph', overlay()?.dataset.networkGraphStats, '8:5');
      await waitFor(() => graphModule.networkGraphOverlay.core, Boolean);
      const reopenedCore = graphModule.networkGraphOverlay.core;
      const reopenedCanvas = overlay()?.querySelector('[data-graph-canvas]')?.getBoundingClientRect();
      check(
        'a cached reopen initializes Cytoscape at the mounted canvas height',
        { width: reopenedCore.width(), height: reopenedCore.height() },
        { width: Math.round(reopenedCanvas.width), height: Math.round(reopenedCanvas.height) }
      );
    } finally {
      releaseFirst();
      indexModule.noteIndex.ensure = originalEnsure;
    }

    graphModule.networkGraphOverlay.close();
    await openPath(outsidePath);
    await waitFor(() => session.documentSession.current()?.path, (path) => path === outsidePath);
    await t.command('view:showNetworkGraph', null, 'toolbar');
    await waitFor(() => overlay()?.dataset.networkGraphStats, (stats) => stats === '8:5');
    await waitFor(
      () => overlay()?.dataset.graphCurrentNode,
      (current) => current === undefined
    );
    check(
      'a note outside the workspace leaves every graph node unemphasized',
      overlay()?.dataset.graphCurrentNode,
      undefined
    );
    check(
      'and the overlay names the current-note mismatch',
      overlay()?.querySelector('header')?.textContent?.includes('The current note is not in this workspace.'),
      true
    );
  } finally {
    graphModule.networkGraphOverlay.close();
    await t.restoreWorkspace(previous);
    try {
      await files.deleteEntry(workspace);
    } catch {
      // Nothing to remove if the folder was never created.
    }
    try {
      await files.deleteEntry(outsidePath);
    } catch {
      // Nothing to remove if the file was never created.
    }
  }

  return { checks, failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name) };
})()
