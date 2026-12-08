import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Where the YAML of a fenced yaml block sits. `start` and `end` bound the content lines without the ending of the last one; they are equal when the fence has no content line. `indent` is the whitespace before the opening fence. */
export type YamlFence = {
  start: number;
  end: number;
  indent: string;
  empty: boolean;
};

export interface YamlFenceScanner {
  find(markdown: string): YamlFence | undefined;
}

const yamlOpening = /^( {0,3})(?:`{3,}|~{3,})[ \t]*ya?ml(?:[ \t].*)?$/;

/** Finds the first closed yaml fence by walking lines with `MarkdownFence`, so it opens and closes by the same rules as every other scan and costs one pass. */
export class LineYamlFenceScanner implements YamlFenceScanner {
  find(markdown: string): YamlFence | undefined {
    const fence = new MarkdownFence();
    let offset = 0;
    let candidate: { start: number; indent: string } | undefined;

    for (const line of MarkdownLines.split(markdown)) {
      const content = MarkdownLines.content(line);
      const wasOpen = fence.open;

      fence.consume(content);

      if (!wasOpen && fence.open) {
        const indent = yamlOpening.exec(content)?.[1];

        candidate =
          indent === undefined
            ? undefined
            : { start: offset + line.length, indent };
      } else if (wasOpen && !fence.open && candidate !== undefined) {
        const empty = offset === candidate.start;
        const end = empty
          ? offset
          : offset - this.endingBefore(markdown, offset);

        return { start: candidate.start, end, indent: candidate.indent, empty };
      }

      offset += line.length;
    }

    return undefined;
  }

  private endingBefore(markdown: string, offset: number): number {
    return markdown.slice(0, offset).endsWith('\r\n') ? 2 : 1;
  }
}

export const yamlFenceScanner: YamlFenceScanner = new LineYamlFenceScanner();
