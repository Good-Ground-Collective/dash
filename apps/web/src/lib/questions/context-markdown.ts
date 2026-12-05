import type {
  ContextBlock,
  ContextInline,
} from '#lib/questions/context-markdown-types.ts';

const bulletLine = /^\s{0,3}[-*+]\s+(.*)$/u;
const inlineToken =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(\S(?:[\s\S]*?\S)?)\*\*|(?<![\w*])\*(?![\s*])([\s\S]*?\S)\*(?![\w*])|(?<![\w_])_(?![\s_])([\s\S]*?\S)_(?![\w_])|\[([^\]\n]+)\]\(([^)\s]+)\)/gu;

/**
 * Reads the Markdown an agent wrote as context into the few things Dash shows: paragraphs,
 * bullet lists, emphasis, strong text, inline code and links. Anything else, raw HTML
 * included, stays literal text, and the result holds no markup for the page to trust.
 */
export class ContextMarkdown {
  static parse(source: string): ContextBlock[] {
    const blocks: ContextBlock[] = [];
    let paragraph: string[] = [];
    let items: string[] = [];

    const flush = (): void => {
      if (paragraph.length > 0) {
        blocks.push({
          kind: 'paragraph',
          children: ContextMarkdown.inline(paragraph.join(' ')),
        });
      }
      if (items.length > 0) {
        blocks.push({
          kind: 'list',
          items: items.map((item) => ContextMarkdown.inline(item)),
        });
      }
      paragraph = [];
      items = [];
    };

    for (const line of source.replaceAll('\r\n', '\n').split('\n')) {
      const bullet = bulletLine.exec(line);
      if (line.trim() === '') {
        flush();
      } else if (bullet !== null) {
        if (paragraph.length > 0) flush();
        items.push(bullet[1] ?? '');
      } else if (items.length > 0 && /^\s+\S/u.test(line)) {
        items[items.length - 1] += ` ${line.trim()}`;
      } else {
        if (items.length > 0) flush();
        paragraph.push(line.trim());
      }
    }
    flush();

    return blocks;
  }

  /** The runs of one line or paragraph of text. */
  static inline(text: string): ContextInline[] {
    const runs: ContextInline[] = [];
    let cursor = 0;

    for (const match of text.matchAll(inlineToken)) {
      if (match.index > cursor) {
        runs.push({ kind: 'text', text: text.slice(cursor, match.index) });
      }
      runs.push(ContextMarkdown.run(match));
      cursor = match.index + match[0].length;
    }
    if (cursor < text.length) {
      runs.push({ kind: 'text', text: text.slice(cursor) });
    }

    return runs;
  }

  private static run(match: RegExpMatchArray): ContextInline {
    const [, tick, code, strong, star, underscore, label, url] = match;
    if (tick !== undefined) {
      return { kind: 'code', text: (code ?? '').trim() };
    }
    if (strong !== undefined) {
      return { kind: 'strong', children: ContextMarkdown.inline(strong) };
    }
    if (star !== undefined || underscore !== undefined) {
      return {
        kind: 'emphasis',
        children: ContextMarkdown.inline(star ?? underscore ?? ''),
      };
    }
    return { kind: 'link', text: label ?? '', url: url ?? '' };
  }
}
