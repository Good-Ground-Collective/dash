import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { yamlFenceScanner } from '#src/bodies/markdown/yaml-fence-scanner.js';

export const metadataMappingSchema = z.record(z.string(), z.unknown());

export type MetadataMapping = z.infer<typeof metadataMappingSchema>;

export type MetadataReading =
  | { malformed: false; value: MetadataMapping }
  | { malformed: true; reason: string };

/** Reads the fenced yaml mapping of a metadata section. It writes nothing to the log, since the yaml it reads comes from a tracker body; a value under an unknown tag reads as if untagged. */
export interface MarkdownMetadata {
  metadata(markdown: string): MetadataReading;
}

export class YamlFenceMarkdownMetadata implements MarkdownMetadata {
  metadata(markdown: string): MetadataReading {
    const fence = yamlFenceScanner.find(markdown);

    if (fence === undefined) {
      return { malformed: true, reason: 'There is no fenced yaml block.' };
    }

    const yaml = markdown.slice(fence.start, fence.end);

    let value: unknown;

    try {
      value = parseYaml(yaml, { logLevel: 'error' });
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
}

export const markdownMetadata: MarkdownMetadata =
  new YamlFenceMarkdownMetadata();
