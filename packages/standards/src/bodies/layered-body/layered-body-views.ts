import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import {
  FenceAwareMarkdownBlocks,
  type MarkdownBlocks,
} from '#src/bodies/markdown-blocks.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

export type CriterionLine = {
  lineIndex: number;
  text: string;
  done: boolean;
};

export const checklistItemPattern = /^( {0,3}-\s+\[)([ xX])(\]\s+)(.*)$/;
/** A fenced yaml block in backticks or tildes. Group 1 is the fence marker, group 2 the YAML, which is absent when the fence closes on the line after it opens, and the closing fence repeats group 1. */
export const yamlFencePattern =
  /(`{3,}|~{3,})ya?ml[^\n]*\n(?:\1|([\s\S]*?)\r?\n\1)/;
const contextLinePattern = /^\*\*Context:\*\*[ \t]*(.*)$/;

export const metadataMappingSchema = z.record(z.string(), z.unknown());

export type MetadataMapping = z.infer<typeof metadataMappingSchema>;

export type MetadataReading =
  | { malformed: false; value: MetadataMapping }
  | { malformed: true; reason: string };

export type WriteupReading = {
  context?: string;
  subsections: { heading: string; markdown: string }[];
};

/** Reads the typed views back out of a block's own markdown. The parser builds the views with it and the renderer compares against it, so both agree on what a block says. */
export interface LayeredBodyViews {
  sectionText(kind: string, markdown: string): string;
  subsectionText(markdown: string): string;
  criteria(markdown: string): CriterionLine[];
  contextLineIndex(headMarkdown: string): number | undefined;
  writeup(markdown: string): WriteupReading;
  metadata(markdown: string): MetadataReading;
}

/** Views derived from markdown by the same line rules the scanner uses. */
export class MarkdownLayeredBodyViews implements LayeredBodyViews {
  private readonly subsectionBlocks: MarkdownBlocks =
    new FenceAwareMarkdownBlocks({
      headingLevel: 3,
    });

  sectionText(kind: string, markdown: string): string {
    if (kind === 'guidedWalkthrough' || kind === 'metadata') {
      return this.detailsInner(markdown);
    }

    return this.subsectionText(markdown);
  }

  subsectionText(markdown: string): string {
    return MarkdownLines.split(markdown).slice(1).join('').trim();
  }

  criteria(markdown: string): CriterionLine[] {
    const fence = new MarkdownFence();
    const items: CriterionLine[] = [];

    MarkdownLines.split(markdown).forEach((line, lineIndex) => {
      const content = MarkdownLines.content(line);

      if (fence.consume(content)) return;

      const match = checklistItemPattern.exec(content);

      if (match === null) return;

      items.push({
        lineIndex,
        text: (match[4] ?? '').trim(),
        done: match[2] !== ' ',
      });
    });

    return items;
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
          markdown: this.subsectionText(segment.markdown),
        })),
    };

    if (context !== '') reading.context = context;

    return reading;
  }

  metadata(markdown: string): MetadataReading {
    const fence = yamlFencePattern.exec(markdown);
    const yaml = fence === null ? undefined : (fence[2] ?? '');

    if (yaml === undefined) {
      return { malformed: true, reason: 'There is no fenced yaml block.' };
    }

    let value: unknown;

    try {
      value = parseYaml(yaml);
    } catch (error) {
      return {
        malformed: true,
        reason: error instanceof Error ? error.message : 'The YAML is invalid.',
      };
    }

    if (value === null || value === undefined) {
      return { malformed: false, value: {} };
    }

    const mapping = metadataMappingSchema.safeParse(value);

    if (!mapping.success) {
      return { malformed: true, reason: 'The YAML is not a mapping.' };
    }

    return { malformed: false, value: mapping.data };
  }

  private detailsInner(markdown: string): string {
    const afterSummary = markdown.search(/<\/summary>/i);
    const start =
      afterSummary === -1
        ? markdown.indexOf('>') + 1
        : afterSummary + '</summary>'.length;
    const end = markdown.lastIndexOf('</details>');

    return markdown.slice(start, end < start ? undefined : end).trim();
  }
}

export const layeredBodyViews: LayeredBodyViews =
  new MarkdownLayeredBodyViews();
