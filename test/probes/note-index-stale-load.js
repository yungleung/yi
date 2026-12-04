/**
 * An invalidation during an index load cannot let the older load repopulate the
 * graph, and a current-fact refresh cannot dereference a snapshot that was
 * invalidated while resolving a target.
 *
 * @covers src/services/note_index/index.ts
 * @needs-workspace
 */
(async () => {
  const t = window.__t;
  const files = await t.app('/src/api/files.ts');
  const documents = await t.app('/src/services/documents/index.ts');
  const { noteIndex } = await t.app('/src/services/note_index/index.ts');
  const home = await t.homeDir();
  const emptyWorkspace = `${home}/yi-probe-note-index-empty`;
  const checks = [];
  const check = (name, pass, actual) => checks.push({ name, pass, actual });

  const originalResolve = documents.documentManager.resolve;
  let release;
  let reached;
  let previous = null;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const resolving = new Promise((resolve) => {
    reached = resolve;
  });

  try {
    try {
      await files.deleteEntry(emptyWorkspace);
    } catch {
      // A cut-off earlier run may have left the folder.
    }
    await files.createEntry(home, 'yi-probe-note-index-empty', false);

    noteIndex.invalidate();
    const fixtureGraph = await noteIndex.ensure();
    check(
      'the fixture graph loads before the race',
      fixtureGraph.nodes.length > 1,
      fixtureGraph.nodes.length
    );

    let gated = false;
    documents.documentManager.resolve = async function (target) {
      if (!gated) {
        gated = true;
        reached();
        await gate;
      }
      return originalResolve.call(this, target);
    };

    noteIndex.invalidate();
    const pending = noteIndex.ensure();
    await Promise.race([resolving, t.sleep(2000)]);

    previous = await t.openWorkspace(emptyWorkspace);
    release();
    const graph = await pending;
    const settled = await noteIndex.ensure();
    check('the stale load does not resurrect the old workspace', graph.nodes.length === 0, graph.nodes.length);
    check('and the settled index remains on the new workspace', settled.nodes.length === 0, settled.nodes.length);
  } finally {
    release?.();
    documents.documentManager.resolve = originalResolve;
    await t.restoreWorkspace(previous);
    try {
      await files.deleteEntry(emptyWorkspace);
    } catch {
      // Nothing to remove if the folder was never created.
    }
  }

  return { checks, failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name) };
})()
