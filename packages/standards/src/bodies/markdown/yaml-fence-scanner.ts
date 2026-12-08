import { LineScan, type DelimiterRun } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Where the YAML of a fenced yaml block sits. `start` and `end` bound the content lines including the ending of the last one, so no trailing newline of a block scalar is lost; they are equal when the fence has no content line. `indent` is the whitespace before the opening fence. */
export type YamlFence = {
  start: number;
  end: number;
  indent: string;
  empty: boolean;
  /** The opening fence's delimiter run, so a caller can lengthen it. */
  opening: FenceRun;
  /** The closing fence's delimiter run. */
  closing: FenceRun;
};

export type FenceRun = { at: number; length: number };

export interface YamlFenceScanner {
  find(markdown: string): YamlFence | undefined;
}

/** Finds the first closed yaml fence by walking lines with `MarkdownFence`, so it opens and closes by the same rules as every other scan and costs one pass. */
export class LineYamlFenceScanner implements YamlFenceScanner {
  private readonly scan = new LineScan();

  find(markdown: string): YamlFence | undefined {
    const fence = new MarkdownFence();
    let offset = 0;
    let candidate:
      { start: number; indent: string; opening: FenceRun } | undefined;

    for (const line of MarkdownLines.split(markdown)) {
      const content = MarkdownLines.content(line);
      const wasOpen = fence.open;

      fence.consume(content);

      if (!wasOpen && fence.open) {
        const run = this.yamlOpening(content);

        candidate =
          run === undefined
            ? undefined
            : {
                start: offset + line.length,
                indent: content.slice(0, run.indent),
                opening: { at: offset + run.indent, length: run.length },
              };
      } else if (wasOpen && !fence.open && candidate !== undefined) {
        const closer = this.scan.delimiter(content);

        return {
          start: candidate.start,
          end: offset,
          indent: candidate.indent,
          empty: offset === candidate.start,
          opening: candidate.opening,
          closing: {
            at: offset + (closer?.indent ?? 0),
            length: closer?.length ?? 0,
          },
        };
      }

      offset += line.length;
    }

    return undefined;
  }

  /** The opening delimiter run when the line is a fence whose info string starts with `yaml` or `yml`. */
  private yamlOpening(content: string): DelimiterRun | undefined {
    const run = this.scan.delimiter(content);

    if (run === undefined) return undefined;

    const word = this.scan.skipBlank(content, run.end);

    if (!this.scan.literalAt(content, word, 'y')) return undefined;

    const afterY = word + 1;
    const afterA = this.scan.at(content, afterY) === 'a' ? afterY + 1 : afterY;

    if (!this.scan.literalAt(content, afterA, 'ml')) return undefined;

    const after = afterA + 2;

    if (after >= content.length) return run;

    const separator = this.scan.at(content, after);

    return (separator === ' ' || separator === '\t') &&
      this.scan.isPlainLine(content, after + 1)
      ? run
      : undefined;
  }
}

export const yamlFenceScanner: YamlFenceScanner = new LineYamlFenceScanner();
