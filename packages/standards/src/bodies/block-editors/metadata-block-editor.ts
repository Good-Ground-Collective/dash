import { stringify as stringifyYaml } from 'yaml';

import {
  layeredBodyViews,
  type MetadataMapping,
  yamlFencePattern,
} from '#src/bodies/layered-body/layered-body-views.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Applies an edited metadata view to an LLM Context block. Only the YAML changes: the block's other text, its fence style and its line endings stay as written. */
export interface MetadataBlockEditor {
  edit(markdown: string, metadata: MetadataMapping): string;
}

export class YamlFenceMetadataBlockEditor implements MetadataBlockEditor {
  edit(markdown: string, metadata: MetadataMapping): string {
    const current = layeredBodyViews.metadata(markdown);

    if (
      !current.malformed &&
      this.sorted(current.value) === this.sorted(metadata)
    ) {
      return markdown;
    }

    const ending = MarkdownLines.dominantEnding(markdown);
    const yaml = MarkdownLines.withEnding(
      stringifyYaml(metadata).trimEnd(),
      ending,
    );
    const fence = yamlFencePattern.exec(markdown);

    if (fence !== null) {
      const yamlStart = fence.index + fence[0].indexOf('\n') + 1;
      const yamlEnd = yamlStart + (fence[2] ?? '').length;
      const closing = fence[2] === undefined ? ending : '';

      return `${markdown.slice(0, yamlStart)}${yaml}${closing}${markdown.slice(yamlEnd)}`;
    }

    return this.withNewFence(markdown, yaml, ending);
  }

  /** Adds a yaml fence before the closing `</details>`, or at the end when there is none, and keeps every existing byte. */
  private withNewFence(markdown: string, yaml: string, ending: string): string {
    const closing = markdown.lastIndexOf('</details>');
    const at = closing === -1 ? markdown.length : closing;
    const before = markdown.slice(0, at);
    const unterminated = before !== '' && !before.endsWith('\n');
    const lastLine = MarkdownLines.split(before).at(-1);
    const needsBlank = lastLine !== undefined && lastLine.trim() !== '';
    const lead = `${unterminated ? ending : ''}${needsBlank ? ending : ''}`;
    const fence = ['```yaml', yaml, '```', ''].join(ending);

    return `${before}${lead}${fence}${markdown.slice(at)}`;
  }

  private sorted(value: MetadataMapping): string {
    return stringifyYaml(value, { sortMapEntries: true });
  }
}

export const metadataBlockEditor: MetadataBlockEditor =
  new YamlFenceMetadataBlockEditor();
