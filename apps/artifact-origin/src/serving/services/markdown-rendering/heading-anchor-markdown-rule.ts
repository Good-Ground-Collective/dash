import type { MarkdownIt, Token } from 'markdown-it';

import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

const unslugged = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;

/** Gives every heading an `id` made from its rendered text, the way github-slugger does: lowercase, punctuation dropped except hyphens and underscores, each space a hyphen, and `-1`, `-2` for repeats. A rendered heading is something a comment can be pinned to, so every id in a document is unique, even when a later heading's own slug equals an earlier suffixed one. */
export class HeadingAnchorMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    converter.core.ruler.push('dash_heading_anchors', (state) => {
      const repeats = new Map<string, number>();
      const emitted = new Set<string>();
      state.tokens.forEach((token, index) => {
        const inline = state.tokens[index + 1];
        if (token.type !== 'heading_open' || inline === undefined) {
          return;
        }
        const base = HeadingAnchorMarkdownRule.slug(
          HeadingAnchorMarkdownRule.textOf(inline.children ?? []),
        );
        let id = base;
        let count = repeats.get(base) ?? 0;
        while (emitted.has(id)) {
          count += 1;
          id = `${base}-${count}`;
        }
        repeats.set(base, count);
        emitted.add(id);
        token.attrSet('id', id);
      });
    });
  }

  /** The text a reader sees in a heading: link labels and code included, link addresses and emphasis marks not. */
  private static textOf(children: readonly Token[]): string {
    return children
      .map((child) => {
        if (child.type === 'text' || child.type === 'code_inline') {
          return child.content;
        }
        return child.type === 'softbreak' || child.type === 'hardbreak'
          ? ' '
          : '';
      })
      .join('');
  }

  private static slug(text: string): string {
    const slug = text.toLowerCase().replace(unslugged, '').replaceAll(' ', '-');
    return slug === '' ? 'section' : slug;
  }
}
