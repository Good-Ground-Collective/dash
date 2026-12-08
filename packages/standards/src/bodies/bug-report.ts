import { z } from 'zod';

import { bodyBlockSchema, checklistItem } from '#src/bodies/body-block.js';
import { BodyFormatDefinition } from '#src/bodies/body-format-definition.js';

/** The kinds a block can have. Each named section is one level-2 heading with its content; `reproductionNotes` is the Reproduction Notes details block and `metadata` the LLM Context details block; `extra` is any other level-2 section; `preamble` is whatever comes before the first heading. */
export const bugReportBlockKinds = [
  'preamble',
  'symptom',
  'environment',
  'stepsToReproduce',
  'expectedVsActual',
  'rootCause',
  'fixedWhen',
  'evidence',
  'reproductionNotes',
  'metadata',
  'extra',
] as const;

const section = z
  .string()
  .min(1)
  .describe('The section content without its heading, trimmed.');

/** The body of a Bug ticket, in the format flight-rules documents in `docs/bug-report-format.md`. */
export const bugReport = new BodyFormatDefinition({
  name: 'bug-report',
  version: '1.0',
  schema: z.object({
    format: z.literal('bug-report'),
    blocks: z
      .array(bodyBlockSchema(bugReportBlockKinds))
      .min(1)
      .describe(
        'Every byte of the body in order. Concatenating the `markdown` of each block reproduces the source exactly. The views are derived from these blocks, which win when they disagree.',
      ),
    sections: z
      .object({
        symptom: section,
        environment: section.optional(),
        stepsToReproduce: section,
        expectedVsActual: section,
        rootCause: section.optional(),
        fixedWhen: section,
        evidence: section.optional(),
        reproductionNotes: section.optional(),
      })
      .describe(
        'The named sections, derived from `blocks`. Symptom, Steps To Reproduce, Expected vs Actual and Fixed When must be present for a body to be valid.',
      ),
    fixedWhenItems: z
      .array(checklistItem)
      .describe('The `- [ ]` and `- [x]` items of Fixed When.'),
    metadata: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('The YAML of the LLM Context block, parsed.'),
  }),
});

export type BugReport = z.infer<typeof bugReport.schema>;

/** What the parser produces: a body whose required sections may be missing because the source did not have them. Every `BugReport` is one. */
export type BugReportDraft = Omit<BugReport, 'sections'> & {
  sections: Partial<BugReport['sections']>;
};
