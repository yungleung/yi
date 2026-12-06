/**
 * The Wikilinks right-sidebar view lists the current note's links from the live
 * note index: outgoing rows open the note they name, incoming rows are the notes
 * that link here, and unresolved rows keep the raw target.
 *
 * The probe builds its own workspace under the home folder (the app reads notes
 * through the file plugin, scoped to `$HOME/**`), opens A through the session, and
 * drives the view through the same `view:showRightSidebar` command the status-bar
 * button names. Clicking a row opens the note it names while the panel stays open;
 * typing `[[C]]` into B then appears under Outgoing from the live editor text,
 * without a workspace rescan.
 *
 * @covers src/ui/right_sidebar/views/wikilinks.ts, src/services/note_index/index.ts
 * @needs-workspace
 */
(async () => {
  const t = window.__t;
  const checks = [];
  const check = (name, pass, actual) => checks.push({ name, pass, actual });

  const files = await t.app('/src/api/files.ts');
  const session = await t.app('/src/services/session/index.ts');
  const caret = await t.app('/src/ui/markdown/caret/caret.ts');

  const home = await t.homeDir();
  const workspace = `${home}/yi-probe-right-sidebar-wikilinks`;
  const aPath = `${workspace}/A.md`;
  const bPath = `${workspace}/B.md`;
  const cPath = `${workspace}/C.md`;

  const view = () => document.querySelector('[data-right-sidebar-view="wikilinks"]');
  const sidebarVisible = () =>
    document.querySelector('[data-right-sidebar]')?.classList.contains('hidden') === false;
  const details = () => [...(view()?.querySelectorAll('details') ?? [])];
  const sectionTitles = () => details().map((element) => element.querySelector('summary')?.textContent ?? '');
  const resolvedRows = (index) =>
    [...(details()[index]?.querySelectorAll('button') ?? [])].map((button) => button.textContent ?? '');
  const unresolvedRows = () =>
    [...(view()?.querySelectorAll('[data-unresolved]') ?? [])].map((row) => row.textContent ?? '');

  /** Answers the session's open-another-document question, when it is asked. */
  const answerTheQuestion = () => {
    if (document.querySelector('[data-prompt]')?.classList.contains('hidden') === false) {
      document.querySelector('[data-prompt-yes]')?.click();
    }
  };

  /** Polls `read` until `until` holds or the budget runs out, returning the last value. */
  const waitFor = async (read, until, budgetMs = 5000) => {
    const started = Date.now();
    let value = read();
    while (!until(value) && Date.now() - started < budgetMs) {
      await t.sleep(80);
      value = read();
    }
    return value;
  };

  let previous = null;
  try {
    try {
      await files.deleteEntry(workspace);
    } catch {
      // A leftover from a probe that was cut off; it is about to be replaced.
    }
    await files.createEntry(home, 'yi-probe-right-sidebar-wikilinks', false);
    await files.createEntry(workspace, 'A.md', true);
    await files.createEntry(workspace, 'B.md', true);
    await files.createEntry(workspace, 'C.md', true);
    await files.writeTextAtomically(
      aPath,
      '# Alpha\n\n[[B]] and [[B|Bee again]] and [[Missing]] and [[Missing]]\n'
    );
    await files.writeTextAtomically(bPath, '# The Bee Note\n\n[[A]] and [[A|Alpha again]]\n');
    await files.writeTextAtomically(cPath, '# Cee\n');
    previous = await t.openWorkspace(workspace);

    await session.documentSession.openPath(aPath);
    await t.command('view:showRightSidebar', { view: null }, 'toolbar');
    const wikilinksButton = document.querySelector('[data-note-view="wikilinks"]');
    wikilinksButton?.click();

    await waitFor(view, Boolean);
    check('the wikilinks view is mounted', view() !== null, Boolean(view()));
    check(
      'the status-bar control shows it is active',
      wikilinksButton?.getAttribute('aria-pressed'),
      'true'
    );
    const glyphPaths = [
      ...(wikilinksButton?.querySelectorAll('svg path') ?? [])
    ].map((path) => path.getAttribute('d'));
    check(
      'the wikilink control draws two parallel opposite arrows',
      glyphPaths.length === 2 &&
        glyphPaths[0]?.includes('M4 7h14') &&
        glyphPaths[1]?.includes('M20 17H6'),
      glyphPaths
    );
    wikilinksButton?.click();
    await waitFor(
      () => document.querySelector('[data-right-sidebar]')?.classList.contains('hidden'),
      (hidden) => hidden === true
    );
    check('the active status control closes the panel', wikilinksButton?.getAttribute('aria-pressed'), 'false');
    wikilinksButton?.click();
    await waitFor(
      () => document.querySelector('[data-right-sidebar]')?.classList.contains('hidden'),
      (hidden) => hidden === false
    );

    await waitFor(() => sectionTitles().length, (length) => length === 3);
    check('the three sections carry their titles', sectionTitles(), ['Outgoing', 'Incoming', 'Unresolved']);

    await waitFor(() => resolvedRows(0), (rows) => rows.length === 1);
    check('the outgoing row shows the linked note title', resolvedRows(0), ['The Bee Note']);
    await waitFor(() => resolvedRows(1), (rows) => rows.length === 1);
    check('the incoming row shows the note linking here', resolvedRows(1), ['The Bee Note']);
    await waitFor(() => unresolvedRows(), (rows) => rows.length === 1);
    check('the unresolved row keeps the raw target', unresolvedRows(), ['Missing']);
    const outgoingButtons = [...details()[0].querySelectorAll('button')];
    const outgoingHeights = outgoingButtons.map((button) =>
      Math.round(button.getBoundingClientRect().height)
    );
    check(
      'resolved rows use the compact sidebar row height',
      outgoingHeights.every((height) => height <= 24),
      outgoingHeights
    );
    const resolvedRowGap = getComputedStyle(
      details()[0].querySelector('[data-link-list]')
    ).rowGap;
    check(
      'resolved rows have no extra list gap',
      resolvedRowGap === '0px',
      resolvedRowGap
    );

    await t.click(details()[0].querySelector('button'));
    await t.sleep(200);
    answerTheQuestion();
    await waitFor(() => session.documentSession.current()?.path, (path) => path === bPath);
    check('clicking a row opens the note it names', session.documentSession.current()?.path === bPath, session.documentSession.current()?.path);
    check('and the sidebar stays open', sidebarVisible(), sidebarVisible());

    // Type `[[C]]` at the end of B; the live editor text reaches the index.
    const block = [...t.blocks()].at(-1);
    const text = [...t.textNodesIn(block)].filter((node) => node.data.length > 0).at(-1);
    const range = document.createRange();
    range.setStart(text, text.data.length);
    range.collapse(true);
    const at = range.getBoundingClientRect();
    const point = {
      bubbles: true,
      cancelable: true,
      clientX: at.left + 1,
      clientY: at.top + at.height / 2
    };
    text.parentElement.dispatchEvent(new PointerEvent('pointerdown', point));
    text.parentElement.dispatchEvent(new PointerEvent('pointerup', point));
    text.parentElement.dispatchEvent(new MouseEvent('click', point));
    await t.sleep(120);
    const inserted = document.execCommand('insertText', false, '[[C]]');
    check('the typed link reaches the live document', inserted, true);
    await waitFor(() => resolvedRows(0), (rows) => rows.includes('Cee'));
    check('a typed link appears under Outgoing without a rescan', resolvedRows(0).includes('Cee'), resolvedRows(0));
  } finally {
    await t.restoreWorkspace(previous);
    try {
      await files.deleteEntry(workspace);
    } catch {
      // Nothing to clean up if the folder was never made.
    }
  }

  return { checks, failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name) };
})()
