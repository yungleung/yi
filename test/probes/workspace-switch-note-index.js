/**
 * Switching workspaces invalidates the note index before any view reloads it.
 *
 * Example: while the Wikilinks panel is open, moving from a workspace whose
 * note links to `Old target` to a workspace containing only `New workspace note`
 * must replace the graph and clear the old link rows.
 *
 * @covers src/services/workspace/index.ts, src/services/note_index/index.ts,
 *   src/ui/right_sidebar/views/wikilinks.ts
 */
(async () => {
  const t = window.__t;
  const files = await t.app('/src/api/files.ts');
  const noteSources = await t.app('/src/api/note_index.ts');
  const session = await t.app('/src/services/session/index.ts');
  const workspace = await t.app('/src/services/workspace/index.ts');
  const { noteIndex } = await t.app('/src/services/note_index/index.ts');
  const { extractCurrentNoteFacts } = await t.app('/src/services/note_index/current.ts');
  const { configManager } = await t.app('/src/services/config_manager.ts');
  const graphModule = await t.app('/src/ui/network_graph/index.ts');
  const originalUpdate = configManager.update;
  let releaseUpdate;
  let updateReached;
  let updateBlocked = false;
  const updateGate = new Promise((resolve) => {
    releaseUpdate = resolve;
  });
  const updateStarted = new Promise((resolve) => {
    updateReached = resolve;
  });
  const checks = [];
  const check = (name, actual, expected) =>
    checks.push({
      name,
      actual,
      expected,
      pass: JSON.stringify(actual) === JSON.stringify(expected)
    });

  const home = await t.homeDir();
  const oldPath = `${home}/yi-probe-workspace-switch-old`;
  const nextPath = `${home}/yi-probe-workspace-switch-new`;
  const oldNote = `${oldPath}/old.md`;
  const nextNote = `${nextPath}/new.md`;
  const waitFor = async (read, until, budgetMs = 3000) => {
    const started = Date.now();
    let value = read();
    while (!until(value) && Date.now() - started < budgetMs) {
      await t.sleep(50);
      value = read();
    }
    return value;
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
  const linkRows = () =>
    [...document.querySelectorAll('[data-right-sidebar-view="wikilinks"] [data-link-target]')]
      .map((row) => row.textContent?.trim() ?? '');
  const unresolvedRows = () =>
    [...document.querySelectorAll('[data-right-sidebar-view="wikilinks"] [data-unresolved]')]
      .map((row) => row.textContent?.trim() ?? '');

  let previous = null;
  try {
    for (const path of [oldPath, nextPath]) {
      try {
        await files.deleteEntry(path);
      } catch {
        // A cut-off earlier run may have left the folder.
      }
    }
    await files.createEntry(home, 'yi-probe-workspace-switch-old', false);
    await files.createEntry(home, 'yi-probe-workspace-switch-new', false);
    await files.writeTextAtomically(oldNote, '# Old workspace note\n\n[[Old target]]\n');
    await files.writeTextAtomically(nextNote, '# New workspace note\n');
    const oldSnapshot = await noteSources.readWorkspaceNoteSources(oldPath);
    check('the scanner sees the old link', oldSnapshot.notes.map((note) => note.outgoing), [
      ['Old target']
    ]);

    previous = await t.openWorkspace(oldPath);
    await openPath(oldNote);
    await t.sleep(200);
    noteIndex.invalidate();
    const startingGraph = await noteIndex.ensure();
    check('the old note is current', session.documentSession.current()?.path, oldNote);
    check(
      'the old note content has its wikilink',
      extractCurrentNoteFacts(session.documentSession.current()?.content ?? '').outgoing,
      ['Old target']
    );
    check('the old note index contains the old note', startingGraph.nodes.map((node) => node.title), [
      'Old workspace note'
    ]);
    check('the old note is the emphasized graph node', startingGraph.currentId, oldNote);
    check('the old note link is unresolved', noteIndex.links().unresolved, ['Old target']);
    await t.command('view:showRightSidebar', { view: null }, 'toolbar');
    await t.command('view:showRightSidebar', { view: 'wikilinks' }, 'toolbar');
    await waitFor(unresolvedRows, (rows) => rows.includes('Old target'));
    check('the old workspace is the starting graph', unresolvedRows(), ['Old target']);

    configManager.update = async function (patch) {
      if (!updateBlocked) {
        updateBlocked = true;
        updateReached();
        await updateGate;
      }
      return originalUpdate.call(this, patch);
    };
    const switching = workspace.workspaceManager.openWorkspace(nextPath);
    await Promise.race([updateStarted, t.sleep(1000)]);
    await t.sleep(250);
    releaseUpdate();
    await switching;
    await waitFor(() => configManager.get()?.workspace, (path) => path === nextPath);
    const graph = await noteIndex.ensure();
    await waitFor(
      () => document.querySelector('[data-right-sidebar-view="wikilinks"]')?.textContent ?? '',
      (text) => !text.includes('Old target')
    );

    check('the persisted workspace is the new one', configManager.get()?.workspace, nextPath);
    check('the note index reads the new workspace', graph.nodes.map((node) => node.title), [
      'New workspace note'
    ]);
    check('the old link info is gone', [linkRows(), unresolvedRows()], [[], []]);

    await t.command('view:showNetworkGraph', null, 'toolbar');
    await waitFor(
      () => document.querySelector('[data-network-graph]')?.dataset.networkGraphStats,
      (stats) => stats === '1:0'
    );
    check(
      'the graph overlay opens the new workspace graph',
      document.querySelector('[data-network-graph]')?.dataset.networkGraphStats,
      '1:0'
    );
    check(
      'the graph overlay labels only the new workspace note',
      graphModule.networkGraphOverlay.core
        .nodes()
        .map((node) => node.data('label'))
        .sort(),
      ['New workspace note']
    );
  } finally {
    releaseUpdate?.();
    configManager.update = originalUpdate;
    graphModule.networkGraphOverlay.close();
    await t.restoreWorkspace(previous);
    for (const path of [oldPath, nextPath]) {
      try {
        await files.deleteEntry(path);
      } catch {
        // Nothing to remove if the folder was never created.
      }
    }
  }

  return { checks, failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name) };
})()
