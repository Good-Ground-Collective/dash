import { listEditPlanner } from '#src/bodies/block-editors/list-edit-planner.js';
import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';
import {
  type PullRequestBodySectionCodec,
  pullRequestBodySectionCodec,
  type TicketReading,
} from '#src/bodies/pull-request-body/pull-request-body-section-codec.js';

/** Writes an edited field back into the block it was read from, touching only the lines the field models. The heading line, line endings and the blank lines that close the block always stay.
 * What Was Changed: a reworded bullet changes its own line and keeps its indent and marker, and its continuation lines too unless the new text has several lines, which replace them; a dropped bullet goes with its continuation lines and nested bullets; added bullets follow the last bullet; prose around the list stays.
 * OTS Materials: only the text inside the details wrapper changes. Ticket Link: only the first ticket line changes. Why Was It Changed is the whole section, so its text is replaced.
 * Text is written without the whitespace that closes it, because the block's own closing whitespace is kept. */
export interface PullRequestBodyBlockEditor {
  editChanges(markdown: string, changes: string[]): string;
  editWhy(markdown: string, why: string): string;
  editOtsMaterials(markdown: string, otsMaterials: string): string;
  editTicket(markdown: string, ticket: TicketReading): string;
}

export class LinePullRequestBodyBlockEditor implements PullRequestBodyBlockEditor {
  private readonly codec: PullRequestBodySectionCodec =
    pullRequestBodySectionCodec;

  editChanges(markdown: string, changes: string[]): string {
    const lines = MarkdownLines.split(markdown);
    const ending = MarkdownLines.dominantEnding(markdown);
    const existing = this.codec.changeItems(markdown);
    const wanted = changes.map((change) => change.trim());
    const sources = new Map<string, string>();

    for (const { source, text } of [...existing].reverse()) {
      sources.set(source, text);
    }

    const plan = listEditPlanner.plan(
      existing.map(({ text }) => text),
      wanted.map((text) => sources.get(text) ?? text),
    );
    const output: (string | undefined)[] = [...lines];

    existing.forEach((item, position) => {
      const target = plan[position];
      const text = target === undefined ? undefined : wanted[target];
      const line = lines[item.lineIndex] ?? '';

      if (text === undefined) {
        for (let index = item.lineIndex; index <= item.endIndex; index += 1) {
          output[index] = undefined;
        }
      } else if (text !== item.text && text !== item.source) {
        const multiline = text.includes('\n');
        const closing = MarkdownLines.endingOf(
          multiline ? (lines[item.endIndex] ?? line) : line,
        );

        output[item.lineIndex] =
          `${item.prefix}${MarkdownLines.withEnding(text, ending)}${closing}`;

        if (multiline) {
          for (
            let index = item.lineIndex + 1;
            index <= item.endIndex;
            index += 1
          ) {
            output[index] = undefined;
          }
        }
      }
    });

    const added = wanted.slice(existing.length);

    if (added.length === 0) return this.joined(output);

    const last = existing.at(-1);
    let anchor = last === undefined ? 0 : last.endIndex;

    while (anchor > 0 && output[anchor] === undefined) anchor -= 1;

    const anchorLine = output[anchor] ?? '';
    const terminated = MarkdownLines.endingOf(anchorLine) === '' ? ending : '';
    const lead = last === undefined ? ending : '';
    const prefix = last?.prefix ?? '- ';
    const following = lines[(last?.endIndex ?? anchor) + 1];
    const trail =
      following !== undefined && !MarkdownLines.isBlank(following)
        ? ending
        : '';

    output[anchor] =
      `${anchorLine}${terminated}${lead}${added.map((text) => `${prefix}${text}${ending}`).join('')}${trail}`;

    return this.joined(output);
  }

  editWhy(markdown: string, why: string): string {
    return this.replaceSection(markdown, why);
  }

  editOtsMaterials(markdown: string, otsMaterials: string): string {
    const headingLength = (MarkdownLines.split(markdown)[0] ?? '').length;
    const body = markdown.slice(headingLength);

    if (!body.trimStart().toLowerCase().startsWith('<details')) {
      return this.replaceSection(markdown, otsMaterials);
    }

    const ending = MarkdownLines.dominantEnding(markdown);
    const { start, end } = markdownDetails.matchedDetailsRange(body);
    const inner = body.slice(start, end);
    const text = MarkdownLines.withEnding(otsMaterials.trim(), ending);
    const replacement =
      inner.trim() === ''
        ? `${ending}${ending}${text}${ending}${ending}`
        : `${inner.slice(0, inner.length - inner.trimStart().length)}${text}${inner.slice(inner.trimEnd().length)}`;

    return `${markdown.slice(0, headingLength)}${body.slice(0, start)}${replacement}${body.slice(end)}`;
  }

  editTicket(markdown: string, ticket: TicketReading): string {
    const text = this.codec.ticketText(ticket);

    if (text === undefined) return markdown;

    const index = this.codec.ticketLineIndex(markdown);

    if (index === undefined) return this.replaceSection(markdown, `- ${text}`);

    const lines = MarkdownLines.split(markdown);
    const line = lines[index] ?? '';
    const content = MarkdownLines.content(line);
    const bullet = /^( {0,3}[-*+])(?=\s|$)(\s*)/.exec(content);
    const prefix =
      bullet === null
        ? (/^\s*/.exec(content)?.[0] ?? '')
        : `${bullet[1] ?? ''}${bullet[2] === '' ? ' ' : (bullet[2] ?? '')}`;

    lines[index] = `${prefix}${text}${MarkdownLines.endingOf(line)}`;

    return lines.join('');
  }

  /** The block with everything after its heading line replaced by the text. */
  private replaceSection(markdown: string, text: string): string {
    const ending = MarkdownLines.dominantEnding(markdown);
    const heading = MarkdownLines.content(
      MarkdownLines.split(markdown)[0] ?? '',
    );
    const content = MarkdownLines.withEnding(text.trim(), ending);

    return `${heading}${ending}${ending}${content}${MarkdownLines.trailingWhitespace(markdown)}`;
  }

  private joined(lines: (string | undefined)[]): string {
    return lines.filter((line) => line !== undefined).join('');
  }
}

export const pullRequestBodyBlockEditor: PullRequestBodyBlockEditor =
  new LinePullRequestBodyBlockEditor();
