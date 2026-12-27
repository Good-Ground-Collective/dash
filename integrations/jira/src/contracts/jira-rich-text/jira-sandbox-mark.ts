import {
  contextSandboxMarkSchema,
  type SandboxMark,
} from '@dash/integrations-core';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const nodesSchema = z.array(z.unknown());

/** The longest yaml block that is parsed. The parser compares each new key with every earlier one, so the time a block takes grows with the square of its length, and the blocks come from descriptions anyone may write. */
const contextYamlMaxLength = 4096;

/** As much of a sent description as finding its nodes needs, whatever else it holds. */
export const jiraSentDocumentSchema = z.looseObject({ content: nodesSchema });

export type JiraSentDocument = z.infer<typeof jiraSentDocumentSchema>;

const contextExpandSchema = z.object({
  type: z.literal('expand'),
  attrs: z.object({ title: z.literal('LLM Context') }),
  content: nodesSchema,
});

const yamlCodeBlockSchema = z
  .object({
    type: z.literal('codeBlock'),
    attrs: z.object({ language: z.enum(['yaml', 'yml']).nullish() }).optional(),
    content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
  })
  .transform(({ content }) => content.map(({ text }) => text).join(''));

/** The sandbox mark of a Jira document, read from the document as sent because its Markdown form loses the block. */
export class JiraSandboxMark {
  /**
   * The mark in the first YAML code block of the first top-level “LLM Context” expand. Null when
   * there is none, it can't be read or it is longer than 4,096 characters. Only the nodes on the way to it are checked, so an odd node
   * elsewhere in the document doesn't hide it.
   */
  static of(document: JiraSentDocument): SandboxMark | null {
    const expand = JiraSandboxMark.first(document.content, contextExpandSchema);
    const yaml = JiraSandboxMark.first(expand?.content, yamlCodeBlockSchema);
    if (
      yaml === undefined ||
      yaml.length > contextYamlMaxLength ||
      !yaml.includes('sandbox')
    ) {
      return null;
    }

    try {
      return contextSandboxMarkSchema.parse(
        parseYaml(yaml, { logLevel: 'error' }),
      );
    } catch {
      return null;
    }
  }

  private static first<Node>(
    nodes: readonly unknown[] | undefined,
    schema: z.ZodType<Node>,
  ): Node | undefined {
    for (const node of nodes ?? []) {
      const read = schema.safeParse(node);
      if (read.success) {
        return read.data;
      }
    }
    return undefined;
  }
}
