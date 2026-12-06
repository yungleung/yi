/**
 * Checks the pure workspace graph: resolution, deduplication, counts, and
 * outgoing/incoming/unresolved link projection.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = mkdtempSync(join(tmpdir(), 'yi-note-index-'));
const bundle = await rolldown({
  input: 'src/services/note_index/graph.ts',
  logLevel: 'silent',
  platform: 'node'
});
const { output } = await bundle.generate({ format: 'esm' });
await bundle.close();
const file = join(directory, 'graph.mjs');
writeFileSync(file, output.find((chunk) => chunk.type === 'chunk').code);
const { buildWorkspaceGraph, currentNoteLinks } = await import(pathToFileURL(file).href);

const currentBundle = await rolldown({
  input: 'src/services/note_index/current.ts',
  logLevel: 'silent',
  platform: 'node'
});
const { output: currentOutput } = await currentBundle.generate({ format: 'esm' });
await currentBundle.close();
const currentFile = join(directory, 'current.mjs');
writeFileSync(currentFile, currentOutput.find((chunk) => chunk.type === 'chunk').code);
const { extractCurrentNoteFacts } = await import(pathToFileURL(currentFile).href);

const notes = [
  { path: '/n/a.md', target: 'a', title: 'A', outgoing: ['b', 'a'] },
  { path: '/n/b.md', target: 'b', title: 'B', outgoing: ['a', 'missing'] },
  { path: '/n/c.md', target: 'c', title: 'C', outgoing: [] }
];
const paths = new Map(notes.map((note) => [note.target, note.path]));
const graph = buildWorkspaceGraph(
  { notes, skipped: 2 },
  { path: '/n/a.md', title: 'A', outgoing: ['c'] },
  (target) => paths.get(target) ?? null
);

const failures = [];
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(`${name}\n  expected ${e}\n  actual   ${a}`);
};

check(
  'edges are unique and sorted by source then target',
  graph.edges,
  [
    { source: '/n/a.md', target: '/n/c.md', rawTarget: 'c' },
    { source: '/n/b.md', target: '/n/a.md', rawTarget: 'a' }
  ]
);
check(
  'counts include self-links and live current-note overrides',
  graph.nodes,
  [
    { id: '/n/a.md', target: 'a', title: 'A', incoming: 1, outgoing: 1 },
    { id: '/n/b.md', target: 'b', title: 'B', incoming: 0, outgoing: 1 },
    { id: '/n/c.md', target: 'c', title: 'C', incoming: 1, outgoing: 0 }
  ]
);
check(
  'current links split resolved and unresolved targets',
  currentNoteLinks(graph, '/n/a.md', {
    path: '/n/a.md',
    title: 'A',
    outgoing: ['c']
  }, (target) => paths.get(target) ?? null),
  {
    outgoing: [{ target: 'c', title: 'C', path: '/n/c.md' }],
    incoming: [{ target: 'b', title: 'B', path: '/n/b.md' }],
    unresolved: []
  }
);
check('the skipped count survives graph construction', graph.skipped, 2);
check('the current path is the emphasized node id', graph.currentId, '/n/a.md');

const selfGraph = buildWorkspaceGraph(
  {
    notes: [{ path: '/n/self.md', target: 'self', title: 'Self', outgoing: ['self'] }],
    skipped: 0
  },
  null,
  (target) => (target === 'self' ? '/n/self.md' : null)
);
check('a self-link remains one edge and one incoming count', selfGraph.nodes, [
  { id: '/n/self.md', target: 'self', title: 'Self', incoming: 1, outgoing: 1 }
]);

const aliasGraph = buildWorkspaceGraph(
  { notes: [{ path: '/n/a.md', target: 'a', title: 'A', outgoing: [] }], skipped: 0 },
  { path: '/n/a.md', title: 'A', outgoing: ['a', 'A'] },
  (target) => (target === 'a' || target === 'A' ? '/n/a.md' : null)
);
check(
  'different spellings of one resolved note are one outgoing row, never unresolved',
  currentNoteLinks(
    aliasGraph,
    '/n/a.md',
    { path: '/n/a.md', title: 'A', outgoing: ['a', 'A'] },
    (target) => (target === 'a' || target === 'A' ? '/n/a.md' : null)
  ),
  {
    outgoing: [
      { target: 'a', title: 'A', path: '/n/a.md' }
    ],
    incoming: [],
    unresolved: []
  }
);

const repeatedGraph = buildWorkspaceGraph(
  {
    notes: [
      { path: '/n/a.md', target: 'a', title: 'A', outgoing: ['b', 'b', 'missing', 'missing'] },
      { path: '/n/b.md', target: 'b', title: 'B', outgoing: ['a', 'a'] }
    ],
    skipped: 0
  },
  null,
  (target) =>
    ({ a: '/n/a.md', b: '/n/b.md' })[target] ?? null
);
check(
  'repeated links list each destination once in source order',
  currentNoteLinks(
    repeatedGraph,
    '/n/a.md',
    {
      path: '/n/a.md',
      title: 'A',
      outgoing: ['b', 'b', 'missing', 'missing']
    },
    (target) =>
      ({ a: '/n/a.md', b: '/n/b.md' })[target] ?? null
  ),
  {
    outgoing: [{ target: 'b', title: 'B', path: '/n/b.md' }],
    incoming: [{ target: 'b', title: 'B', path: '/n/b.md' }],
    unresolved: ['missing']
  }
);

const facts = extractCurrentNoteFacts(
  [
    'See [[Alpha|shown]] and [[Missing]].',
    'A citation [@smith2020, p. 4] plus @jones2019.',
    'Escaped \\[[No]] and `[[Code]]`.'
  ].join('\n')
);
check('current wikilinks preserve targets and source order', facts.outgoing, [
  'Alpha',
  'Missing'
]);
check('current citation sources preserve their parser values', facts.citationSources, [
  '[@smith2020, p. 4]',
  '@jones2019'
]);

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('note index: graph, link, and current-note facts agree');
