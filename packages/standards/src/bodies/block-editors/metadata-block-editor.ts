import { stringify as stringifyYaml } from 'yaml';

import {
  layeredBodyViews,
  type MetadataMapping,
} from '#src/bodies/layered-body-views.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Applies an edited metadata view to an LLM Context block by rewriting only the YAML inside its fence. */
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
    const fence = /(```ya?ml[^\n]*\n)([\s\S]*?)(\r?\n```)/;

    if (fence.test(markdown)) {
      return markdown.replace(
        fence,
        (_match, open: string, _yaml: string, close: string) =>
          `${open}${yaml}${close}`,
      );
    }

    return [
      '<details>',
      '<summary>LLM Context</summary>',
      '<!-- flight-rules:metadata -->',
      '',
      '```yaml',
      yaml,
      '```',
      '',
      '</details>',
      '',
    ].join(ending);
  }

  private sorted(value: MetadataMapping): string {
    return stringifyYaml(value, { sortMapEntries: true });
  }
}

export const metadataBlockEditor: MetadataBlockEditor =
  new YamlFenceMetadataBlockEditor();
