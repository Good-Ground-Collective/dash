import { z } from 'zod';

import { bodyBlockSchema, checklistItem } from '#src/bodies/body-block.js';
import { BodyFormatDefinition } from '#src/bodies/body-format-definition.js';

export const layeredBodyLevels = ['initiative', 'epic', 'ticket'] as const;

/** The kinds a block can have. Each named section is one level-2 heading with its content; `extra` is any other level-2 section; `preamble` is whatever comes before the first heading; `metadata` is the LLM Context details block. */
export const layeredBodyBlockKinds = [
  'preamble',
  'problemStatement',
  'solution',
  'acceptanceCriteria',
  'technicalWriteup',
  'guidedWalkthrough',
  'metadata',
  'extra',
] as const;

const section = z
  .string()
  .min(1)
  .describe('The section content without its heading, trimmed.');

const subsection = z.object({
  heading: z.string().min(1).describe('The level-3 heading text.'),
  markdown: z.string().describe('Everything under that heading, trimmed.'),
});

/** A decomposed node body: an initiative, epic or ticket written to flight-rules' layered-body format. */
export const layeredBody = new BodyFormatDefinition({
  name: 'layered-body',
  version: '1.0',
  schema: z.object({
    format: z.literal('layered-body'),
    level: z
      .enum(layeredBodyLevels)
      .optional()
      .describe(
        'Absent when unknown: a body read back from a tracker does not say its level.',
      ),
    blocks: z
      .array(bodyBlockSchema(layeredBodyBlockKinds))
      .min(1)
      .describe(
        'Every byte of the body in order. Concatenating the `markdown` of each block reproduces the source exactly. The views are derived from these blocks, which win when they disagree.',
      ),
    sections: z
      .object({
        problemStatement: section,
        solution: section,
        acceptanceCriteria: section,
        technicalWriteup: section.optional(),
        guidedWalkthrough: section.optional(),
      })
      .describe(
        'The named sections, derived from `blocks`. The three required sections must be present for a body to be valid.',
      ),
    acceptanceCriteriaItems: z
      .array(checklistItem)
      .describe('The `- [ ]` and `- [x]` items of the Acceptance Criteria.'),
    technicalWriteup: z
      .object({
        context: z
          .string()
          .optional()
          .describe('The text after `**Context:**`, when the line is present.'),
        subsections: z
          .array(subsection)
          .describe(
            'The level-3 headings, such as Ticket Sketch, Decisions, Deferred, Out of scope and Gaps and traps.',
          ),
      })
      .optional()
      .describe('The High-level technical writeup, when the body has one.'),
    metadata: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('The YAML of the LLM Context block, parsed.'),
  }),
});

export type LayeredBody = z.infer<typeof layeredBody.schema>;

/** What the parser produces: a body whose required sections may be missing because the source did not have them. Every `LayeredBody` is one. */
export type LayeredBodyDraft = Omit<LayeredBody, 'sections'> & {
  sections: Partial<LayeredBody['sections']>;
};
