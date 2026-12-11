import type {
  ContextBlock,
  ContextInline,
} from '#lib/questions/context-markdown-types.ts';

const bulletLine = /^\s*[-*+]\s+(.*)$/u;
const numberedLine = /^\s*(\d{1,3})[.)]\s+(.*)$/u;
const inlineToken =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(\S(?:[\s\S]*?\S)?)\*\*|(?<![\w*])\*(?![\s*])([\s\S]*?\S)\*(?![\w*])|(?<![\w_])_(?![\s_])([\s\S]*?\S)_(?![\w_])|\[([^\]]+)\]\(([^)\s]+)\)/gu;

/**
 * Reads the Markdown an agent wrote into the few things Dash shows: paragraphs, line breaks,
 * bullet and numbered lists, emphasis, strong text, inline code and links. Anything else, raw
 * HTML included, stays literal text, and the result holds no markup for the page to trust.
 * As in CommonMark, only a 1 turns a paragraph's next line into a numbered list.
 */
export class ContextMarkdown {
  static parse(source: string): ContextBlock[] {
    const blocks: ContextBlock[] = [];
    let paragraph: string[] = [];
    let items: string[] = [];
    let start: number | null = null;

    const flush = (): void => {
      if (paragraph.length > 0) {
        blocks.push({
          kind: 'paragraph',
          children: ContextMarkdown.inline(paragraph.join('\n')),
        });
      }
      if (items.length > 0) {
        const children = items.map((item) => ContextMarkdown.inline(item));
        blocks.push(
          start === null
            ? { kind: 'list', items: children }
            : { kind: 'numbered-list', start, items: children },
        );
      }
      paragraph = [];
      items = [];
      start = null;
    };

    for (const line of source.replaceAll('\r\n', '\n').split('\n')) {
      const bullet = bulletLine.exec(line);
      const numbered = numberedLine.exec(line);
      const number = Number(numbered?.[1]);
      if (line.trim() === '') {
        flush();
      } else if (bullet !== null) {
        if (paragraph.length > 0 || start !== null) flush();
        items.push(bullet[1] ?? '');
      } else if (
        numbered !== null &&
        (paragraph.length === 0 || number === 1)
      ) {
        if (start === null) {
          flush();
          start = number;
        }
        items.push(numbered[2] ?? '');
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
        runs.push(...ContextMarkdown.lines(text.slice(cursor, match.index)));
      }
      runs.push(ContextMarkdown.run(match));
      cursor = match.index + match[0].length;
    }
    if (cursor < text.length) {
      runs.push(...ContextMarkdown.lines(text.slice(cursor)));
    }

    return runs;
  }

  /** Plain text as a run per line, with a break between them. */
  private static lines(text: string): ContextInline[] {
    return text
      .split('\n')
      .flatMap((line, index): ContextInline[] => [
        ...(index > 0 ? [{ kind: 'break' } as const] : []),
        ...(line === '' ? [] : [{ kind: 'text', text: line } as const]),
      ]);
  }

  private static run(match: RegExpMatchArray): ContextInline {
    const [, tick, code, strong, star, underscore, label, url] = match;
    if (tick !== undefined) {
      return { kind: 'code', text: (code ?? '').replaceAll('\n', ' ').trim() };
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
    return {
      kind: 'link',
      text: (label ?? '').replaceAll('\n', ' '),
      url: url ?? '',
    };
  }
}
