/**
 * Which works one or more citations ask a reference for.
 *
 * A citation names its works by key, and the card that shows what a key stands for
 * (`ui/markdown/citation_preview.ts`) asks the bibliography for each of them. This is the rule in
 * front of that call: the keys the citation names, each once, and only the ones the library holds —
 * because a key the library does not hold is a key citation-js refuses to format (it throws, which
 * is why the in-text formatting leaves such a source raw), so it is a work with nothing to show
 * rather than an error, and a citation that names the same work twice asks for one reference.
 *
 * The order it returns is the citation's own; the *printed* order is the CSL style's, which sorts
 * what it is given (APA alphabetically, Vancouver by citation order).
 *
 * May import: the citation parser (`citations/parse.ts`), and nothing else — whether the library
 * holds a key is handed in, so the rule is checked in Node. Upholds: one answer to "which works
 * do these citations stand for", so the card and the formatter cannot disagree.
 */

import { parseCitation } from '../../citations/parse';

/** The works a set of citation sources names, split by whether `holds` recognises each key. */
export interface CitedReferenceReport {
  readonly cited: readonly string[];
  readonly held: readonly string[];
  readonly missing: readonly string[];
}

/**
 * The works `sources` cite — each key once, in first-seen order — and which of them `holds`
 * recognises. `held` and `missing` are the two halves of `cited`, so a caller can format the works
 * it holds and name the ones it does not from a single pass over the sources.
 *
 * Example: `citedReferenceReport(['@a; @b', '@a', '[@x]'], holds)` returns
 * `{ cited: ['a', 'b', 'x'], held: ['a', 'b'], missing: ['x'] }` when `holds` accepts `a` and `b`.
 */
export function citedReferenceReport(
  sources: readonly string[],
  holds: (id: string) => boolean
): CitedReferenceReport {
  const cited: string[] = [];
  for (const source of sources) {
    for (const item of parseCitation(source).items) {
      if (!cited.includes(item.id)) {
        cited.push(item.id);
      }
    }
  }
  return {
    cited,
    held: cited.filter(holds),
    missing: cited.filter((id) => !holds(id))
  };
}

/** The works `value` cites that `holds` recognises, in the order the citation names them. */
export function referenceIds(value: string, holds: (id: string) => boolean): string[] {
  return [...citedReferenceReport([value], holds).held];
}
