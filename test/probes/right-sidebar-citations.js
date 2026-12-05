/**
 * The Citations right-sidebar view lists only the works the current note cites,
 * in the configured CSL style, and names any cited key the bibliography does not
 * hold. A note with no citations shows the empty state.
 *
 * The probe reads the expected entries from the very service the view uses
 * (`bibliographyManager.citedReferences`), so it asserts the list is exactly the
 * cited-only, CSL-ordered output rather than re-typing a style's punctuation.
 *
 * @covers src/ui/right_sidebar/views/citations.ts, src/services/bibliography/index.ts
 * @needs-workspace
 */
(async () => {
  const t = window.__t;
  const checks = [];
  const check = (name, actual, expected) =>
    checks.push({ name, actual, expected, pass: JSON.stringify(actual) === JSON.stringify(expected) });

  const bibliography = await t.app('/src/services/bibliography/index.ts');
  const noteIndexModule = await t.app('/src/services/note_index/index.ts');

  const view = () => document.querySelector('[data-right-sidebar-view="citations"]');
  const listItems = () =>
    [...(view()?.querySelectorAll('[data-citations-list] li') ?? [])].map((item) => item.textContent);
  const noteText = () => view()?.querySelector('[data-citations-note]')?.textContent ?? null;
  const missingText = () => view()?.querySelector('[data-citations-missing]')?.textContent ?? null;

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

  // 1. Exactly the works a note cites, in the style's own order.
  await t.load('Cited: [@smith2020, p. 4] and @jones2019.\n');
  noteIndexModule.noteIndex.invalidate();
  await noteIndexModule.noteIndex.ensure();
  await waitFor(
    () => noteIndexModule.noteIndex.citationSources().length,
    (count) => count === 2
  );
  const expected = bibliography.bibliographyManager.citedReferences(
    noteIndexModule.noteIndex.citationSources()
  );
  await t.command('view:showRightSidebar', { view: null }, 'toolbar');
  await t.command('view:showRightSidebar', { view: 'citations' }, 'toolbar');
  await waitFor(view, Boolean);
  check('the citations view is mounted', view() !== null, true);

  const listed = await waitFor(() => listItems(), (items) => items.length === 2);
  check('the view settles on exactly two cited works', listed.length, 2);
  check('the view lists exactly the cited works', listed, [...expected.entries]);
  check(
    'the cited works are Smith and Jones, not the whole library',
    listed.every((entry) => /Smith|Jones/.test(entry)),
    true
  );
  check('and no cited key is missing', missingText(), null);

  // 2. A cited key the bibliography does not hold is named below the list.
  await t.load('Cited: [@smith2020] and [@nowhere].\n');
  noteIndexModule.noteIndex.invalidate();
  await noteIndexModule.noteIndex.ensure();
  await waitFor(missingText, (text) => text !== null);
  check('an unknown key is named below the list', (missingText() ?? '').includes('nowhere'), true);

  // 3. A note with no citations says so.
  await t.load('No citations here.\n');
  noteIndexModule.noteIndex.invalidate();
  await noteIndexModule.noteIndex.ensure();
  await waitFor(noteText, (text) => text !== null);
  check('a note with no citations shows the empty state', noteText(), 'This note has no citations.');

  return { checks, failed: checks.filter((entry) => !entry.pass).map((entry) => entry.name) };
})()
