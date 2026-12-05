/**
 * The current note's full-parse facts: its wikilink targets and citation sources.
 *
 * Example: `extractCurrentNoteFacts('[[A|a]] and [@smith2020]')` returns
 * `{ outgoing: ['A'], citationSources: ['[@smith2020]'] }`, both in source order.
 *
 * May import: the Markdown parser, its walker, and the wikilink reader. Upholds: this
 * is the only whole-note parse outside the editor — the workspace graph reads the Rust
 * scanner's compact records, never the remark pipeline.
 */

import { walk } from '../../ui/markdown/syntax/node_walk';
import { parseMarkdown } from '../../ui/markdown/syntax/parser';
import { wikilinkParts } from '../../ui/markdown/syntax/wikilink_text';

/** What one full parse of the current note yields, kept by the note-index service. */
export interface CurrentNoteFacts {
  readonly outgoing: readonly string[];
  readonly citationSources: readonly string[];
}

/**
 * Parses the current note once and reads its wikilink targets and citation sources.
 *
 * Example: `extractCurrentNoteFacts('[[A]] and [@smith2020, p. 4]')` returns
 * `{ outgoing: ['A'], citationSources: ['[@smith2020, p. 4]'] }`.
 */
export function extractCurrentNoteFacts(markdown: string): CurrentNoteFacts {
  const outgoing: string[] = [];
  const citationSources: string[] = [];
  walk(parseMarkdown(markdown), (node) => {
    if (node.type === 'wikilink') {
      outgoing.push(wikilinkParts(String(node.value)).target);
    }
    if (node.type === 'citation') {
      citationSources.push(String(node.value));
    }
  });
  return { outgoing, citationSources };
}
