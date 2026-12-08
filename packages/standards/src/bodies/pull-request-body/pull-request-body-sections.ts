import { layeredBodyViews } from '#src/bodies/layered-body/layered-body-views.js';
import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

export type TicketReading = {
  id?: string | undefined;
  url?: string | undefined;
};

const linkPattern = /^\[([^\]]*)\]\(([^)\s]*)\)$/;
const urlPattern = /^https?:\/\/\S+$/i;

/** Reads the fields of a pull request body out of a block's own markdown, and writes them back as the block flight-rules renders. The parser reads with it, the renderer compares and edits with it, and the builder renders with it, so all three agree on what a block says. */
export interface PullRequestBodySections {
  changes(markdown: string): string[];
  why(markdown: string): string;
  otsMaterials(markdown: string): string;
  ticket(markdown: string): TicketReading | undefined;
  changesSection(changes: string[]): string;
  whySection(why: string): string;
  otsMaterialsSection(otsMaterials: string): string;
  ticketSection(ticket: TicketReading): string | undefined;
  withContent(markdown: string, section: string): string;
}

/** Reads and writes the four sections by line rules, never by a syntax tree. */
export class LineRulePullRequestBodySections implements PullRequestBodySections {
  private readonly scanner = new LineScan();

  /** The top-level bullets under What Was Changed, without their marker. */
  changes(markdown: string): string[] {
    const fence = new MarkdownFence();
    const changes: string[] = [];

    for (const line of MarkdownLines.split(markdown).slice(1)) {
      const content = MarkdownLines.content(line);

      if (fence.consume(content)) continue;

      const text = this.bulletText(content);

      if (text !== undefined) changes.push(text);
    }

    return changes;
  }

  why(markdown: string): string {
    return layeredBodyViews.subsectionText(markdown);
  }

  /** The text inside the details wrapper when the section opens with one, otherwise the section text. */
  otsMaterials(markdown: string): string {
    const body = MarkdownLines.split(markdown).slice(1).join('');

    return body.trimStart().toLowerCase().startsWith('<details')
      ? layeredBodyViews.detailsText(body)
      : body.trim();
  }

  /** The first line of the section, read as `[id](url)`, a bare url or a bare id. */
  ticket(markdown: string): TicketReading | undefined {
    const line = MarkdownLines.split(markdown)
      .slice(1)
      .map((candidate) => MarkdownLines.content(candidate).trim())
      .find((candidate) => candidate !== '');

    if (line === undefined) return undefined;

    const text = this.bulletText(line) ?? line;
    const link = linkPattern.exec(text);

    if (link !== null) return { id: link[1] ?? '', url: link[2] ?? '' };
    if (urlPattern.test(text)) return { url: text };

    return text === '' ? undefined : { id: text };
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
    const { id, url } = ticket;

    if (id !== undefined && url !== undefined) {
      return `## Ticket Link\n\n- [${id}](${url})`;
    }

    if (id !== undefined) return `## Ticket Link\n\n- ${id}`;
    if (url !== undefined) return `## Ticket Link\n\n- ${url}`;

    return undefined;
  }

  /** The block with its content replaced by a rendered section. The block keeps its own heading line, line endings and the blank lines that close it. */
  withContent(markdown: string, section: string): string {
    const ending = MarkdownLines.dominantEnding(markdown);
    const heading = MarkdownLines.content(
      MarkdownLines.split(markdown)[0] ?? '',
    );
    const content = section.slice(section.indexOf('\n\n') + 2);

    return `${heading}${ending}${ending}${MarkdownLines.withEnding(content, ending)}${MarkdownLines.trailingWhitespace(markdown)}`;
  }

  /** The text of a `-`, `*` or `+` bullet indented by up to three spaces, or undefined when the line is not one. */
  private bulletText(content: string): string | undefined {
    const marker = this.scanner.spaces(content, 3);

    if (!'-*+'.includes(this.scanner.at(content, marker) || '\0')) {
      return undefined;
    }

    const rest = content.slice(marker + 1);

    return rest === '' || /^\s/.test(rest) ? rest.trim() : undefined;
  }
}

export const pullRequestBodySections: PullRequestBodySections =
  new LineRulePullRequestBodySections();
