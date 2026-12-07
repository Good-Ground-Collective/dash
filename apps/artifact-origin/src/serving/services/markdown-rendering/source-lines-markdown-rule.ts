import type { MarkdownIt, Token } from 'markdown-it';

import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

const attribute = 'data-source-lines';
const tagged = new Set([
  'paragraph_open',
  'heading_open',
  'bullet_list_open',
  'ordered_list_open',
  'list_item_open',
  'blockquote_open',
  'table_open',
  'tr_open',
  'hr',
]);
const wrapped = ['fence', 'code_block'] as const;
/** The range of each code token, kept apart from its attributes, which markdown-it writes on the inner `<code>`. */
const codeRanges = new WeakMap<Token, string>();
const outerTag = /^<(pre|figure)/u;

/** Marks every rendered block with `data-source-lines="start-end"`: the 1-based, inclusive lines of the Markdown source it came from, the same shape as a text anchor's `sourceLines`. A comment on rendered text maps back to the agent's source through it. Code blocks carry it on their outer `<pre>` (or a diagram's `<figure>`), not on the inner `<code>`. */
export class SourceLinesMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    converter.core.ruler.push('dash_source_lines', (state) => {
      const lines = state.src.split('\n');
      for (const token of state.tokens) {
        const range = SourceLinesMarkdownRule.rangeOf({ token, lines });
        if (range === null) {
          continue;
        }
        if (wrapped.some((name) => name === token.type)) {
          codeRanges.set(token, range);
        } else if (tagged.has(token.type) && !token.hidden) {
          token.attrSet(attribute, range);
        }
      }
    });

    for (const name of wrapped) {
      const original = converter.renderer.rules[name];
      converter.renderer.rules[name] = (tokens, index, options, env, self) => {
        const token = tokens[index];
        const html =
          original === undefined
            ? self.renderToken(tokens, index, options)
            : original(tokens, index, options, env, self);
        const lines =
          token === undefined ? null : (codeRanges.get(token) ?? null);
        return lines === null
          ? html
          : html.replace(outerTag, `<$1 ${attribute}="${lines}"`);
      };
    }
  }

  /** The token's lines with trailing blank lines dropped, which markdown-it counts into a block that a blank line follows. */
  private static rangeOf(props: {
    token: Token;
    lines: readonly string[];
  }): string | null {
    if (props.token.map === null) {
      return null;
    }
    const [start, stop] = props.token.map;
    let end = stop;
    while (end > start + 1 && (props.lines[end - 1] ?? '').trim() === '') {
      end -= 1;
    }
    return `${start + 1}-${end}`;
  }
}
