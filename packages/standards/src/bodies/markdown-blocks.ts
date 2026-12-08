import { z } from 'zod';

import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';
import {
  noScanProbe,
  type ScanProbe,
} from '#src/bodies/markdown/scan-probe.js';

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
  probe: z
    .custom<ScanProbe>()
    .default(noScanProbe)
    .describe('Receives the characters each scan step reads.'),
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
  private readonly headingLevel: number;
  private readonly detailsSummaries: RegExp[];
  private readonly probe: ScanProbe;
  private readonly scanner: LineScan;

  constructor(props: FenceAwareMarkdownBlocksProps) {
    const parsed = fenceAwareMarkdownBlocksPropsSchema.parse(props);

    this.headingLevel = parsed.headingLevel;
    this.detailsSummaries = parsed.detailsSummaries;
    this.probe = parsed.probe;
    this.scanner = new LineScan(parsed.probe);
  }

  scan(markdown: string): MarkdownSegment[] {
    const lines = MarkdownLines.split(markdown);
    const segments: MarkdownSegment[] = [];
    const fence = new MarkdownFence(this.probe);
    const detailsEnds = this.detailsEnds(lines);
    let open: OpenSegment | undefined;
    let index = 0;

    while (index < lines.length) {
      const line = lines[index] ?? '';
      const content = MarkdownLines.content(line);

      this.probe.visit(line.length);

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

      this.probe.visit(details.length);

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

  private trimmed(text: string | undefined): string | undefined {
    if (text === undefined) return undefined;

    let end = text.length;

    while (end > 0 && this.isBlankChar(this.scanner.at(text, end - 1))) {
      end -= 1;
    }

    return text.slice(0, end);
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
    this.scanner.visit(line.length);

    return MarkdownLines.isBlank(line);
  }

  private isBlankChar(char: string): boolean {
    return char === ' ' || char === '\t';
  }

  /** Pairs each line that starts a `<details` block with the line that closes it, in one forward pass. Lines inside fenced code do not count. A block that never closes has no entry. */
  private detailsEnds(lines: string[]): Map<number, number> {
    const ends = new Map<number, number>();
    const pending: { line: number; baseline: number }[] = [];
    const fence = new MarkdownFence(this.probe);
    let depth = 0;

    lines.forEach((line, index) => {
      const text = MarkdownLines.content(line);

      this.probe.visit(line.length);

      if (fence.consume(text)) return;

      const baseline = depth;

      const first = this.scanner.skipWhitespace(text);

      if (this.scanner.literalAt(text, first, '<details')) {
        pending.push({ line: index, baseline });
      }

      depth += this.scanner.count(text, '<details', true);
      depth = Math.max(0, depth - this.scanner.count(text, '</details>'));

      while (pending.length > 0 && depth <= (pending.at(-1)?.baseline ?? 0)) {
        const resolved = pending.pop();

        if (resolved !== undefined) ends.set(resolved.line, index);
      }
    });

    return ends;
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

    this.scanner.visit(summary.length);

    return this.detailsSummaries.some((pattern) => pattern.test(summary))
      ? summary
      : undefined;
  }
}
