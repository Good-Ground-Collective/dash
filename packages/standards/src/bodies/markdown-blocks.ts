import { z } from 'zod';

import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** One run of lines. `preamble` is whatever precedes the first boundary, `heading` is a heading with its content, `details` is a standalone `<details>` block with the blank lines after it, and `tail` is non-blank text that follows a `details` block before the next heading. */
export type MarkdownSegment = {
  kind: 'preamble' | 'heading' | 'details' | 'tail';
  heading?: string;
  markdown: string;
};

/** Cuts markdown into consecutive segments that, joined, give the markdown back byte for byte. */
export interface MarkdownBlocks {
  scan(markdown: string): MarkdownSegment[];
}

const fenceAwareMarkdownBlocksPropsSchema = z.object({
  headingLevel: z
    .number()
    .int()
    .min(1)
    .max(6)
    .describe('The heading level that starts a segment.'),
  detailsSummaries: z
    .array(z.instanceof(RegExp))
    .default([])
    .describe(
      'A `<details>` block whose summary matches one of these is its own segment. Any other `<details>` block stays inside the segment it appears in.',
    ),
});

export type FenceAwareMarkdownBlocksProps = z.input<
  typeof fenceAwareMarkdownBlocksPropsSchema
>;

type DetailsTagCounts = { opens: number; closes: number };

type OpenSegment = {
  kind: MarkdownSegment['kind'];
  heading?: string;
  lines: string[];
};

/** A hand-written line scanner that skips fenced code and unmatched `<details>` blocks, and keeps every line ending. It builds no syntax tree, so nothing is normalised. */
export class FenceAwareMarkdownBlocks implements MarkdownBlocks {
  private readonly headingLevel: number;
  private readonly detailsSummaries: RegExp[];
  private readonly scanner: LineScan;

  constructor(props: FenceAwareMarkdownBlocksProps) {
    const parsed = fenceAwareMarkdownBlocksPropsSchema.parse(props);

    this.headingLevel = parsed.headingLevel;
    this.detailsSummaries = parsed.detailsSummaries;
    this.scanner = new LineScan();
  }

  scan(markdown: string): MarkdownSegment[] {
    const lines = MarkdownLines.split(markdown);
    const segments: MarkdownSegment[] = [];
    const fence = new MarkdownFence();
    const detailsEnds = this.detailsEnds(lines);
    let open: OpenSegment | undefined;
    let index = 0;

    while (index < lines.length) {
      const line = lines[index] ?? '';
      const content = MarkdownLines.content(line);

      const inFence = fence.consume(content);
      const heading = inFence
        ? undefined
        : this.trimmed(this.headingText(content));

      if (heading !== undefined) {
        this.close(segments, open);
        open = { kind: 'heading', heading, lines: [line] };
        index += 1;
        continue;
      }

      const end = inFence ? undefined : detailsEnds.get(index);

      if (end === undefined) {
        open ??= this.openUnheaded(segments);
        open.lines.push(line);
        index += 1;
        continue;
      }

      const details = lines.slice(index, end + 1).join('');

      const summary = this.matchedSummary(details);

      if (summary === undefined) {
        open ??= this.openUnheaded(segments);
        open.lines.push(...lines.slice(index, end + 1));
        index = end + 1;
        continue;
      }

      let next = end + 1;

      while (next < lines.length && this.isBlank(lines[next] ?? '')) {
        next += 1;
      }

      this.close(segments, open);
      open = undefined;
      segments.push({
        kind: 'details',
        heading: summary,
        markdown: lines.slice(index, next).join(''),
      });
      index = next;
    }

    this.close(segments, open);

    return segments;
  }

  private openUnheaded(segments: MarkdownSegment[]): OpenSegment {
    return { kind: segments.length === 0 ? 'preamble' : 'tail', lines: [] };
  }

  private close(
    segments: MarkdownSegment[],
    open: OpenSegment | undefined,
  ): void {
    if (open === undefined) return;

    const segment: MarkdownSegment = {
      kind: open.kind,
      markdown: open.lines.join(''),
    };

    if (open.heading !== undefined) segment.heading = open.heading;
    segments.push(segment);
  }

  /** The heading text without trailing whitespace or an optional ATX closing sequence. */
  private trimmed(text: string | undefined): string | undefined {
    if (text === undefined) return undefined;

    const end = this.withoutBlanks(text, text.length);
    let hashes = end;

    while (hashes > 0 && this.scanner.at(text, hashes - 1) === '#') {
      hashes -= 1;
    }

    const closes =
      hashes < end &&
      (hashes === 0 || this.isBlankChar(this.scanner.at(text, hashes - 1)));

    return text.slice(0, closes ? this.withoutBlanks(text, hashes) : end);
  }

  private withoutBlanks(text: string, from: number): number {
    let end = from;

    while (end > 0 && this.isBlankChar(this.scanner.at(text, end - 1))) {
      end -= 1;
    }

    return end;
  }

  /** The heading text of an ATX heading at exactly this level, with its trailing whitespace still on. */
  private headingText(content: string): string | undefined {
    const indent = this.scanner.spaces(content, 3);

    if (this.scanner.run(content, indent, '#') !== this.headingLevel) {
      return undefined;
    }

    const afterHashes = indent + this.headingLevel;
    const text = this.scanner.skipBlank(content, afterHashes);
    const first = this.scanner.at(content, text);

    if (text === afterHashes || first === '' || /\s/.test(first)) {
      return undefined;
    }

    return this.scanner.isPlainLine(content, text + 1)
      ? content.slice(text)
      : undefined;
  }

  private isBlank(line: string): boolean {
    return MarkdownLines.isBlank(line);
  }

  private isBlankChar(char: string): boolean {
    return char === ' ' || char === '\t';
  }

  /** Pairs each line that starts a `<details` block with the line that closes it, in one forward pass. Lines inside fenced code do not count. A block that never closes has no entry. */
  private detailsEnds(lines: string[]): Map<number, number> {
    const ends = new Map<number, number>();
    const pending: { line: number; baseline: number }[] = [];
    const fence = new MarkdownFence();
    let depth = 0;

    lines.forEach((line, index) => {
      const text = MarkdownLines.content(line);

      if (fence.consume(text)) return;

      const baseline = depth;

      const first = this.scanner.skipWhitespace(text);

      if (this.scanner.literalAt(text, first, '<details')) {
        pending.push({ line: index, baseline });
      }

      const tags = this.detailsTags(text);

      depth += tags.opens;
      depth = Math.max(0, depth - tags.closes);

      while (pending.length > 0 && depth <= (pending.at(-1)?.baseline ?? 0)) {
        const resolved = pending.pop();

        if (resolved !== undefined) ends.set(resolved.line, index);
      }
    });

    return ends;
  }

  /** How many `<details` openers and `</details>` closers the line holds outside inline code spans. A backtick run with no matching run on the line is plain text, so tags after it still count. */
  private detailsTags(text: string): DetailsTagCounts {
    const spans = this.scanner.codeSpans(text, 0);
    const tags = { opens: 0, closes: 0 };
    let index = 0;

    while (index < text.length) {
      if (this.scanner.at(text, index) === '`') {
        index = spans.get(index) ?? index + this.scanner.run(text, index, '`');
      } else if (this.opensAt(text, index)) {
        tags.opens += 1;
        index += '<details'.length;
      } else if (this.scanner.literalAt(text, index, '</details>')) {
        tags.closes += 1;
        index += '</details>'.length;
      } else {
        index += 1;
      }
    }

    return tags;
  }

  private opensAt(text: string, index: number): boolean {
    const end = index + '<details'.length;

    return (
      this.scanner.literalAt(text, index, '<details') &&
      !/\w/.test(this.scanner.at(text, end))
    );
  }

  private matchedSummary(details: string): string | undefined {
    const opener = '<summary>';
    const start = this.scanner.indexOf(details, opener, 0, true);
    const end =
      start < 0
        ? -1
        : this.scanner.indexOf(
            details,
            '</summary>',
            start + opener.length,
            true,
          );

    if (end < 0) return undefined;

    const summary = details.slice(start + opener.length, end).trim();

    return this.detailsSummaries.some((pattern) => pattern.test(summary))
      ? summary
      : undefined;
  }
}
