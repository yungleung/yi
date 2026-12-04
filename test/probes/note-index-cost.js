/**
 * The workspace index's cost: a 323 KB current note and every other fixture note
 * are scanned once, but the remark parser runs only for the current note. Opening
 * and closing the right sidebar keeps the same mounted editor blocks.
 *
 * @covers src/services/note_index/index.ts, src/services/note_index/current.ts,
 *   src/ui/right_sidebar/shell.ts
 * @needs-workspace
 * @needs-large-document
 */
(async () => {
  const t = window.__t;
  const checks = [];
  const check = (name, pass, actual) => checks.push({ name, pass, actual });

  const session = await t.app('/src/services/session/index.ts');
  const { noteIndex } = await t.app('/src/services/note_index/index.ts');
  const { parseMarkdownCallCount } = await t.app('/src/ui/markdown/syntax/parser.ts');
  const workspace = `${window.__probePaths.checkout}test/fixtures/workspace`;
  const largePath = `${workspace}/notes/Western Philosophy/Hannah Arendt/The Human Condition.md`;

  const waitFor = async (read, until, budgetMs = 12000) => {
    const started = Date.now();
    let value = read();
    while (!until(value) && Date.now() - started < budgetMs) {
      await t.sleep(80);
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

  const opening = session.documentSession.openPath(largePath);
  await t.sleep(150);
  answerTheQuestion();
  await opening;
  await waitFor(() => session.documentSession.current()?.path, (path) => path === largePath);
  await t.sleep(300);

  noteIndex.invalidate();
  const beforeParse = parseMarkdownCallCount();
  const started = performance.now();
  const graph = await noteIndex.ensure();
  const indexMs = Math.round(performance.now() - started);
  const parsed = parseMarkdownCallCount() - beforeParse;

  check('the fixture graph contains many notes', graph.nodes.length > 1, graph.nodes.length);
  check('indexing the current note parses Markdown exactly once', parsed === 1, true);

  const editor = t.prose();
  const blocksBefore = t.blocks().length;
  await t.command('view:showRightSidebar', { view: 'wikilinks' }, 'toolbar');
  await waitFor(
    () => document.querySelector('[data-right-sidebar]')?.classList.contains('hidden'),
    (hidden) => hidden === false
  );
  const blocksOpen = t.blocks().length;
  await t.command('view:showRightSidebar', { view: null }, 'toolbar');
  await waitFor(
    () => document.querySelector('[data-right-sidebar]')?.classList.contains('hidden'),
    Boolean
  );
  const blocksClosed = t.blocks().length;

  check('opening the right sidebar keeps the editor mounted', t.prose() === editor, true);
  check('closing it keeps the same editor mounted', t.prose() === editor, true);

  return {
    checks,
    failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name),
    measurements: {
      workspaceNotes: graph.nodes.length,
      indexMs,
      parseMarkdownCalls: parsed,
      mountedBlocks: { before: blocksBefore, open: blocksOpen, closed: blocksClosed }
    }
  };
})()
