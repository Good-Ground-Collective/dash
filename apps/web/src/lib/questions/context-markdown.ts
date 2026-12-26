import type {
  ContextBlock,
  ContextInline,
} from '#lib/questions/context-markdown-types.ts';

const bulletLine = /^\s*[-*+]\s+(.*)$/u;
const numberedLine = /^\s*(\d{1,3})[.)]\s+(.*)$/u;
const headingLine = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/u;
const fenceLine = /^ {0,3}(?:(`{3,})(?![^`]*`)|(~{3,}))/u;
const taskItem = /^\[([ xX])\]\s+(.*)$/su;
const inlineToken =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(\S(?:[\s\S]*?\S)?)\*\*|(?<![\w*])\*(?![\s*])([\s\S]*?\S)\*(?![\w*])|(?<![\w_])_(?![\s_])([\s\S]*?\S)_(?![\w_])|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/gu;

/**
 * Reads the Markdown an agent wrote into the few things Dash shows: paragraphs, line breaks,
 * headings, bullet, numbered and task lists, fenced code blocks, emphasis, strong text, inline
 * code and links. Anything else, raw HTML included, stays literal text, and the result holds no
 * markup for the page to trust. As in CommonMark, only a 1 turns a paragraph's next line into a
 * numbered list. A bullet list becomes a task list only when every item opens with a box.
 */
export class ContextMarkdown {
  static parse(source: string): ContextBlock[] {
    const blocks: ContextBlock[] = [];
    let prose: string[] = [];
    let fence: { marker: string; lines: string[] } | null = null;

    const flush = (): void => {
      blocks.push(...ContextMarkdown.prose(prose));
      prose = [];
    };

    for (const line of source.replaceAll('\r\n', '\n').split('\n')) {
      const opening: RegExpExecArray | null =
        fence === null ? fenceLine.exec(line) : null;
      const heading: RegExpExecArray | null =
        fence === null ? headingLine.exec(line) : null;
      if (fence !== null && ContextMarkdown.closes(line, fence.marker)) {
        blocks.push({ kind: 'code-block', text: fence.lines.join('\n') });
        fence = null;
      } else if (fence !== null) {
        fence.lines.push(line);
      } else if (opening !== null) {
        flush();
        fence = { marker: opening[1] ?? opening[2] ?? '```', lines: [] };
      } else if (heading !== null) {
        flush();
        const text = (heading[2] ?? '').trim();
        if (text !== '') {
          blocks.push({
            kind: 'heading',
            level: (heading[1] ?? '#').length,
            children: ContextMarkdown.inline(text),
          });
        }
      } else {
        prose.push(line);
      }
    }
    flush();
    if (fence !== null) {
      blocks.push({ kind: 'code-block', text: fence.lines.join('\n') });
    }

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

  /** Lines with no heading or fence among them, as paragraphs and lists. */
  private static prose(lines: readonly string[]): ContextBlock[] {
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
        blocks.push(ContextMarkdown.list(items, start));
      }
      paragraph = [];
      items = [];
      start = null;
    };

    for (const line of lines) {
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

  /** A run of items as a numbered list from `start`, or else a task list when every item opens with a box, or a bullet list. */
  private static list(items: string[], start: number | null): ContextBlock {
    if (start !== null) {
      return {
        kind: 'numbered-list',
        start,
        items: items.map((item) => ContextMarkdown.inline(item)),
      };
    }
    const tasks = items.map((item) => taskItem.exec(item));
    if (tasks.every((task) => task !== null)) {
      return {
        kind: 'task-list',
        items: tasks.map((task) => ({
          checked: task[1] !== ' ',
          children: ContextMarkdown.inline(task[2] ?? ''),
        })),
      };
    }
    return {
      kind: 'list',
      items: items.map((item) => ContextMarkdown.inline(item)),
    };
  }

  /** Whether a line closes a fence opened by `marker`: the same character, at least as many times, and nothing after. */
  private static closes(line: string, marker: string): boolean {
    const trimmed = line.trim();
    const char = marker[0] ?? '`';
    return (
      trimmed.length >= marker.length &&
      [...trimmed].every((each) => each === char)
    );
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
