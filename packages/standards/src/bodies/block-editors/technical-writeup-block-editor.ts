import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';
import { layeredBodyViewReader } from '#src/bodies/layered-body/layered-body-view-reader.js';
import {
  FenceAwareMarkdownBlockScanner,
  type MarkdownBlockScanner,
  type MarkdownSegment,
} from '#src/bodies/markdown/markdown-block-scanner.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

export type WriteupEdit = {
  context?: string | undefined;
  subsections: { heading: string; markdown: string }[];
};

/** Applies an edited writeup view to a High-level technical writeup block. Only a changed context line or a changed subsection is rewritten, so the prose between them stays as written. */
export interface TechnicalWriteupBlockEditor {
  edit(markdown: string, writeup: WriteupEdit): string;
}

export class SubsectionTechnicalWriteupBlockEditor implements TechnicalWriteupBlockEditor {
  private readonly blocks: MarkdownBlockScanner =
    new FenceAwareMarkdownBlockScanner({
      headingLevel: 3,
    });

  edit(markdown: string, writeup: WriteupEdit): string {
    const ending = MarkdownLines.dominantEnding(markdown);
    const segments = this.blocks.scan(markdown);
    const head = segments.find((segment) => segment.kind !== 'heading');
    const existing = segments.filter((segment) => segment.kind === 'heading');
    const pieces = [
      this.editedHead(head?.markdown ?? '', writeup.context, ending),
    ];

    writeup.subsections.forEach((wanted, position) => {
      const current = existing[position];
      const previous = pieces.join('');

      if (current === undefined) {
        pieces.push(
          this.padding(previous, ending),
          this.rendered(wanted, ending, `${ending}${ending}`),
        );
      } else if (this.matches(current, wanted)) {
        pieces.push(current.markdown);
      } else {
        pieces.push(
          this.rendered(
            wanted,
            ending,
            MarkdownLines.trailingWhitespace(current.markdown),
            current,
          ),
        );
      }
    });

    return pieces.join('');
  }

  private matches(
    current: MarkdownSegment,
    wanted: { heading: string; markdown: string },
  ): boolean {
    return (
      current.heading === wanted.heading &&
      markdownSections.subsectionText(current.markdown) === wanted.markdown
    );
  }

  private rendered(
    wanted: { heading: string; markdown: string },
    ending: string,
    trailing: string,
    current?: MarkdownSegment,
  ): string {
    const headingLine =
      current !== undefined && current.heading === wanted.heading
        ? MarkdownLines.content(MarkdownLines.split(current.markdown)[0] ?? '')
        : `### ${wanted.heading}`;
    const body = MarkdownLines.withEnding(wanted.markdown, ending);

    return `${headingLine}${ending}${body === '' ? '' : `${ending}${body}`}${trailing === '' ? ending : trailing}`;
  }

  private padding(previous: string, ending: string): string {
    if (previous === '' || /(\r?\n)[ \t]*(\r?\n)$/.test(previous)) return '';

    return previous.endsWith('\n') ? ending : `${ending}${ending}`;
  }

  private editedHead(
    head: string,
    context: string | undefined,
    ending: string,
  ): string {
    const current = layeredBodyViewReader.writeup(head).context;
    const wanted = context === '' ? undefined : context;

    if (current === wanted) return head;

    const lines = MarkdownLines.split(head);
    const index = layeredBodyViewReader.contextLineIndex(head);

    if (index !== undefined && wanted === undefined) {
      return lines.filter((_line, position) => position !== index).join('');
    }

    if (index !== undefined) {
      lines[index] =
        `**Context:** ${wanted}${MarkdownLines.endingOf(lines[index] ?? '')}`;

      return lines.join('');
    }

    const first = lines[0] ?? '';
    const afterHeading =
      MarkdownLines.endingOf(first) === '' ? `${first}${ending}` : first;
    const hasBlank = MarkdownLines.isBlank(lines[1] ?? 'x');
    const insertAt = hasBlank ? 2 : 1;

    return [
      afterHeading,
      ...lines.slice(1, insertAt),
      ...(hasBlank ? [] : [ending]),
      `**Context:** ${wanted}${ending}`,
      ending,
      ...lines.slice(insertAt),
    ].join('');
  }
}

export const technicalWriteupBlockEditor: TechnicalWriteupBlockEditor =
  new SubsectionTechnicalWriteupBlockEditor();
