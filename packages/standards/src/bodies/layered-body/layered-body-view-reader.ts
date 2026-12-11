import {
  FenceAwareMarkdownBlockScanner,
  type MarkdownBlockScanner,
} from '#src/bodies/markdown/markdown-block-scanner.js';
import {
  type CriterionLine,
  markdownChecklist,
} from '#src/bodies/markdown/markdown-checklist.js';
import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';
import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';
import { contextLinePattern } from '#src/bodies/layered-body/layered-body-patterns.js';
import type { WriteupReading } from '#src/bodies/layered-body/writeup-reading.js';
import {
  markdownMetadata,
  type MetadataReading,
} from '#src/bodies/markdown/markdown-metadata.js';

/** Reads the typed views back out of a block's own markdown. The parser builds the views with it and the renderer compares against it, so both agree on what a block says. */
export interface LayeredBodyViewReader {
  sectionText(kind: string, markdown: string): string;
  criteria(markdown: string): CriterionLine[];
  contextLineIndex(headMarkdown: string): number | undefined;
  writeup(markdown: string): WriteupReading;
  metadata(markdown: string): MetadataReading;
}

/** Views derived from markdown by the same line rules the scanner uses. */
export class MarkdownLayeredBodyViewReader implements LayeredBodyViewReader {
  private readonly subsectionBlocks: MarkdownBlockScanner =
    new FenceAwareMarkdownBlockScanner({
      headingLevel: 3,
    });

  sectionText(kind: string, markdown: string): string {
    if (kind === 'guidedWalkthrough' || kind === 'metadata') {
      return markdownDetails.detailsText(markdown);
    }

    return markdownSections.subsectionText(markdown);
  }

  criteria(markdown: string): CriterionLine[] {
    return markdownChecklist.criteria(markdown);
  }

  contextLineIndex(headMarkdown: string): number | undefined {
    const fence = new MarkdownFence();
    const lines = MarkdownLines.split(headMarkdown);

    for (const [lineIndex, line] of lines.entries()) {
      const content = MarkdownLines.content(line);

      if (fence.consume(content)) continue;
      if (contextLinePattern.test(content)) return lineIndex;
    }

    return undefined;
  }

  writeup(markdown: string): WriteupReading {
    const segments = this.subsectionBlocks.scan(markdown);
    const head = segments.find((segment) => segment.kind !== 'heading');
    const contextIndex = this.contextLineIndex(head?.markdown ?? '');
    const contextLine =
      contextIndex === undefined
        ? undefined
        : MarkdownLines.split(head?.markdown ?? '')[contextIndex];
    const context = (
      contextLinePattern.exec(MarkdownLines.content(contextLine ?? ''))?.[1] ??
      ''
    ).trim();

    const reading: WriteupReading = {
      subsections: segments
        .filter((segment) => segment.kind === 'heading')
        .map((segment) => ({
          heading: segment.heading ?? '',
          markdown: markdownSections.subsectionText(segment.markdown),
        })),
    };

    if (context !== '') reading.context = context;

    return reading;
  }

  metadata(markdown: string): MetadataReading {
    return markdownMetadata.metadata(markdown);
  }
}

export const layeredBodyViewReader: LayeredBodyViewReader =
  new MarkdownLayeredBodyViewReader();
