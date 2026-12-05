/**
 * Checks the cited-only bibliography report: unique first-seen citation keys,
 * the held/missing split against a library, and the order it is reported in.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = mkdtempSync(join(tmpdir(), 'yi-citation-report-'));
const load = async (input, name) => {
  const bundle = await rolldown({ input, logLevel: 'silent', platform: 'node' });
  const { output } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const file = join(directory, `${name}.mjs`);
  writeFileSync(file, output.find((chunk) => chunk.type === 'chunk').code);
  return await import(pathToFileURL(file).href);
};

const { citedReferenceReport } = await load(
  'src/services/bibliography/reference.ts',
  'reference'
);

const failures = [];
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(`${name}\n  expected ${e}\n  actual   ${a}`);
};

const report = citedReferenceReport(
  ['[@b, p. 2; @a]', '@b', '[@missing]'],
  (key) => key === 'a' || key === 'b'
);

check('cited keys are unique and keep first-seen order', report.cited, ['b', 'a', 'missing']);
check('held keys are listed in the same order', report.held, ['b', 'a']);
check('missing keys are named once', report.missing, ['missing']);

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('bibliography citations: cited-only report agrees');
