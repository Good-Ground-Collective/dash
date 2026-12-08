import { listEditPlanner } from '#src/bodies/block-editors/list-edit-planner.js';
import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';
import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

export type TicketReading = {
  id?: string | undefined;
  url?: string | undefined;
};

/** A top-level bullet under What Was Changed: the index of its line in the block, the text before its words (indent, marker and the space after it), its words, the index of the last line that belongs to it and its source text, which is its words followed by its continuation lines, joined with `\n`. */
export type ChangeItem = {
  lineIndex: number;
  prefix: string;
  text: string;
  endIndex: number;
  source: string;
};

const urlPattern = /^https?:\/\/\S+$/i;

/** Reads the fields of a pull request body out of a block's own markdown, and writes them back as the block flight-rules renders. The parser reads with it, the renderer compares with it, the block editor locates lines with it, and the builder renders with it, so all four agree on what a block says. */
export interface PullRequestBodySectionCodec {
  changes(markdown: string): string[];
  changeItems(markdown: string): ChangeItem[];
  why(markdown: string): string;
  otsMaterials(markdown: string): string;
  ticket(markdown: string): TicketReading | undefined;
  ticketLineIndex(markdown: string): number | undefined;
  changesSection(changes: string[]): string;
  whySection(why: string): string;
  otsMaterialsSection(otsMaterials: string): string;
  ticketSection(ticket: TicketReading): string | undefined;
  ticketText(ticket: TicketReading): string | undefined;
}

type Bullet = { indent: number; prefix: string; text: string };

/** Reads and writes the four sections by line rules, never by a syntax tree. */
export class LineRulePullRequestBodySectionCodec implements PullRequestBodySectionCodec {
  private readonly scanner = new LineScan();

  /** The top-level bullets under What Was Changed, without their marker. */
  changes(markdown: string): string[] {
    return this.changeItems(markdown).map(({ text }) => text);
  }

  /** The bullets that are not nested under another bullet, outside code fences. A bullet indented two or more spaces past the last top-level bullet's marker is nested under it. */
  changeItems(markdown: string): ChangeItem[] {
    const fence = new MarkdownFence();
    const lines = MarkdownLines.split(markdown);
    const found: { lineIndex: number; prefix: string; text: string }[] = [];
    let topIndent: number | undefined;

    lines.forEach((line, lineIndex) => {
      const content = MarkdownLines.content(line);

      if (lineIndex === 0 || fence.consume(content)) return;

      const bullet = this.bullet(content);

      if (bullet === undefined) return;
      if (topIndent !== undefined && bullet.indent >= topIndent + 2) return;

      topIndent = bullet.indent;
      found.push({ lineIndex, prefix: bullet.prefix, text: bullet.text });
    });

    return found.map((item, position) => {
      const next = found[position + 1]?.lineIndex ?? lines.length;
      const endIndex = Math.min(
        listEditPlanner.continuationEnd(lines, item.lineIndex),
        next - 1,
      );
      const continuation = lines
        .slice(item.lineIndex + 1, endIndex + 1)
        .map((line) => MarkdownLines.content(line));

      return {
        ...item,
        endIndex,
        source: [item.text, ...continuation].join('\n'),
      };
    });
  }

  why(markdown: string): string {
    return markdownSections.subsectionText(markdown);
  }

  /** The text inside the details wrapper when the section opens with one, otherwise the section text. */
  otsMaterials(markdown: string): string {
    const body = MarkdownLines.split(markdown).slice(1).join('');

    return body.trimStart().toLowerCase().startsWith('<details')
      ? markdownDetails.matchedDetailsText(body)
      : body.trim();
  }

  /** The first line of the section, read as `[id](url)`, a bare url or a bare id. */
  ticket(markdown: string): TicketReading | undefined {
    const index = this.ticketLineIndex(markdown);

    if (index === undefined) return undefined;

    const line = MarkdownLines.content(
      MarkdownLines.split(markdown)[index] ?? '',
    ).trim();
    const text = this.bullet(line)?.text ?? line;
    const link = this.link(text);

    if (link !== undefined) return link;
    if (urlPattern.test(text)) return { url: text };

    return text === '' ? undefined : { id: text };
  }

  /** The index of the first line after the heading that is not blank. */
  ticketLineIndex(markdown: string): number | undefined {
    const index = MarkdownLines.split(markdown).findIndex(
      (line, position) => position > 0 && !MarkdownLines.isBlank(line),
    );

    return index === -1 ? undefined : index;
  }

  changesSection(changes: string[]): string {
    return `## What Was Changed\n\n${changes.map((change) => `- ${change}`).join('\n')}`;
  }

  whySection(why: string): string {
    return `## Why Was It Changed\n\n${why}`;
  }

  otsMaterialsSection(otsMaterials: string): string {
    return `## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n${otsMaterials}\n\n</details>`;
  }

  /** A markdown link when a URL is present, the bare id when only an id is, the bare URL when only a URL is, and nothing when neither is. */
  ticketSection(ticket: TicketReading): string | undefined {
    const text = this.ticketText(ticket);

    return text === undefined ? undefined : `## Ticket Link\n\n- ${text}`;
  }

  ticketText(ticket: TicketReading): string | undefined {
    const { id, url } = ticket;

    if (id !== undefined && url !== undefined) return `[${id}](${url})`;

    return id ?? url;
  }

  /** `[id](url)` where the url has no whitespace and balanced parentheses and the link ends the text. One pass over the text. */
  private link(text: string): TicketReading | undefined {
    if (this.scanner.at(text, 0) !== '[') return undefined;

    const close = text.indexOf(']');

    if (close === -1 || this.scanner.at(text, close + 1) !== '(') {
      return undefined;
    }

    let depth = 1;

    for (let index = close + 2; index < text.length; index += 1) {
      const char = this.scanner.at(text, index);

      if (/\s/.test(char)) return undefined;
      if (char === '(') depth += 1;

      if (char === ')') {
        depth -= 1;

        if (depth === 0) {
          return index === text.length - 1
            ? { id: text.slice(1, close), url: text.slice(close + 2, index) }
            : undefined;
        }
      }
    }

    return undefined;
  }

  /** A `-`, `*` or `+` bullet indented by up to three spaces: its indent, the text before its words and its words. Undefined when the line is not one. */
  private bullet(content: string): Bullet | undefined {
    const indent = this.scanner.spaces(content, 3);

    if (!'-*+'.includes(this.scanner.at(content, indent) || '\0')) {
      return undefined;
    }

    const rest = content.slice(indent + 1);

    if (rest !== '' && !/^\s/.test(rest)) return undefined;

    const text = rest.trim();
    const gap = text === '' ? ' ' : rest.slice(0, rest.indexOf(text));

    return { indent, prefix: `${content.slice(0, indent + 1)}${gap}`, text };
  }
}

export const pullRequestBodySectionCodec: PullRequestBodySectionCodec =
  new LineRulePullRequestBodySectionCodec();
