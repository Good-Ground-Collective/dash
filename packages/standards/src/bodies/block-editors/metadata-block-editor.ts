import { stringify as stringifyYaml } from 'yaml';

import {
  markdownMetadata,
  type MetadataMapping,
} from '#src/bodies/markdown/markdown-metadata.js';
import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';
import { yamlFenceScanner } from '#src/bodies/markdown/yaml-fence-scanner.js';

/** Applies an edited metadata view to an LLM Context block. Only the YAML changes: the block's other text, its fence style and its line endings stay as written. */
export interface MetadataBlockEditor {
  edit(markdown: string, metadata: MetadataMapping): string;
}

export class YamlFenceMetadataBlockEditor implements MetadataBlockEditor {
  private readonly scan = new LineScan();

  edit(markdown: string, metadata: MetadataMapping): string {
    const current = markdownMetadata.metadata(markdown);

    if (
      !current.malformed &&
      this.sorted(current.value) === this.sorted(metadata)
    ) {
      return markdown;
    }

    const ending = MarkdownLines.dominantEnding(markdown);
    const yaml = MarkdownLines.withEnding(stringifyYaml(metadata), ending);
    const fence = yamlFenceScanner.find(markdown);

    if (fence !== undefined) {
      const indented = yaml
        .split(ending)
        .map((line) => (line === '' ? line : `${fence.indent}${line}`))
        .join(ending);
      const character = markdown.charAt(fence.opening.at);
      const run = this.fenceRun(
        indented.split(ending),
        character,
        fence.opening.length,
      );
      const opening = run === undefined ? undefined : character.repeat(run);

      if (opening === undefined) {
        return `${markdown.slice(0, fence.start)}${indented}${markdown.slice(fence.end)}`;
      }

      return [
        markdown.slice(0, fence.opening.at),
        opening,
        markdown.slice(fence.opening.at + fence.opening.length, fence.start),
        indented,
        markdown.slice(fence.end, fence.closing.at),
        opening,
        markdown.slice(fence.closing.at + fence.closing.length),
      ].join('');
    }

    return this.withNewFence(markdown, yaml, ending);
  }

  /** Adds a yaml fence before the closing `</details>`, or at the end when there is none, and keeps every existing byte. */
  private withNewFence(markdown: string, yaml: string, ending: string): string {
    const closing = this.scan.lastClosingDetails(markdown);
    const at = closing === -1 ? markdown.length : closing;
    const before = markdown.slice(0, at);
    const unterminated = before !== '' && !before.endsWith('\n');
    const lastLine = MarkdownLines.split(before).at(-1);
    const needsBlank = lastLine !== undefined && lastLine.trim() !== '';
    const lead = `${unterminated ? ending : ''}${needsBlank ? ending : ''}`;
    const run = this.fenceRun(yaml.split(ending), '`', 3) ?? 3;
    const delimiter = '`'.repeat(run);
    const fence = `${delimiter}yaml${ending}${yaml}${delimiter}${ending}`;

    return `${before}${lead}${fence}${markdown.slice(at)}`;
  }

  /** The delimiter length that keeps `lines` from closing a fence of `character` and at least `length`, or `undefined` when no line would close it and the delimiters can stay. */
  private fenceRun(
    lines: string[],
    character: string,
    length: number,
  ): number | undefined {
    let longest = 0;

    for (const line of lines) {
      const run = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];

      if (run?.startsWith(character) && run.length >= length) {
        longest = Math.max(longest, run.length);
      }
    }

    return longest === 0 ? undefined : longest + 1;
  }

  private sorted(value: MetadataMapping): string {
    return stringifyYaml(value, { sortMapEntries: true });
  }
}

export const metadataBlockEditor: MetadataBlockEditor =
  new YamlFenceMetadataBlockEditor();
