import type { MarkdownIt } from 'markdown-it';

import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

const anchorlessCharacters = /[^\p{L}\p{N}\s_-]/gu;

/** Gives every heading an `id` made from its text, as GitHub does, with `-2`, `-3` for repeats, so a rendered heading is something a comment can be pinned to. */
export class HeadingAnchorMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    converter.core.ruler.push('dash_heading_anchors', (state) => {
      const taken = new Map<string, number>();
      state.tokens.forEach((token, index) => {
        const inline = state.tokens[index + 1];
        if (token.type !== 'heading_open' || inline === undefined) {
          return;
        }
        const base = HeadingAnchorMarkdownRule.slug(inline.content);
        const seen = taken.get(base) ?? 0;
        taken.set(base, seen + 1);
        token.attrSet('id', seen === 0 ? base : `${base}-${seen + 1}`);
      });
    });
  }

  private static slug(text: string): string {
    const slug = text
      .toLowerCase()
      .replace(anchorlessCharacters, '')
      .trim()
      .replace(/\s+/gu, '-');
    return slug === '' ? 'section' : slug;
  }
}
