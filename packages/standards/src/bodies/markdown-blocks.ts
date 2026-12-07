import { z } from 'zod';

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

type OpenSegment = {
  kind: MarkdownSegment['kind'];
  heading?: string;
  lines: string[];
};

/** A hand-written line scanner that skips fenced code and unmatched `<details>` blocks, and keeps every line ending. It builds no syntax tree, so nothing is normalised. */
export class FenceAwareMarkdownBlocks implements MarkdownBlocks {
  private readonly headingLine: RegExp;
  private readonly detailsSummaries: RegExp[];

  constructor(props: FenceAwareMarkdownBlocksProps) {
    const parsed = fenceAwareMarkdownBlocksPropsSchema.parse(props);

    this.headingLine = new RegExp(
      `^ {0,3}#{${parsed.headingLevel}}[ \\t]+(\\S.*?)[ \\t]*$`,
    );
    this.detailsSummaries = parsed.detailsSummaries;
  }

  scan(markdown: string): MarkdownSegment[] {
    const lines = MarkdownLines.split(markdown);
    const segments: MarkdownSegment[] = [];
    const fence = new MarkdownFence();
    let open: OpenSegment | undefined;
    let index = 0;

    while (index < lines.length) {
      const line = lines[index] ?? '';
      const content = MarkdownLines.content(line);
      const inFence = fence.consume(content);
      const heading = inFence ? undefined : this.headingLine.exec(content)?.[1];

      if (heading !== undefined) {
        this.close(segments, open);
        open = { kind: 'heading', heading, lines: [line] };
        index += 1;
        continue;
      }

      const end = inFence ? undefined : this.standaloneDetailsEnd(lines, index);

      if (end === undefined) {
        open ??= this.openUnheaded(segments);
        open.lines.push(line);
        index += 1;
        continue;
      }

      const summary = this.matchedSummary(lines.slice(index, end + 1).join(''));

      if (summary === undefined) {
        open ??= this.openUnheaded(segments);
        open.lines.push(...lines.slice(index, end + 1));
        index = end + 1;
        continue;
      }

      let next = end + 1;

      while (next < lines.length && MarkdownLines.isBlank(lines[next] ?? '')) {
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

  private standaloneDetailsEnd(
    lines: string[],
    index: number,
  ): number | undefined {
    if (
      !MarkdownLines.content(lines[index] ?? '')
        .trimStart()
        .startsWith('<details')
    ) {
      return undefined;
    }

    const inner = new MarkdownFence();
    let depth = 0;

    for (let cursor = index; cursor < lines.length; cursor += 1) {
      const text = MarkdownLines.content(lines[cursor] ?? '');

      if (inner.consume(text)) continue;

      depth += (text.match(/<details\b/g) ?? []).length;
      depth -= (text.match(/<\/details>/g) ?? []).length;

      if (depth <= 0) return cursor;
    }

    return undefined;
  }

  private matchedSummary(details: string): string | undefined {
    const summary = /<summary>([\s\S]*?)<\/summary>/i
      .exec(details)?.[1]
      ?.trim();

    if (summary === undefined) return undefined;

    return this.detailsSummaries.some((pattern) => pattern.test(summary))
      ? summary
      : undefined;
  }
}
