import { z } from 'zod';

import { briefingCountsSchema } from '#src/briefing/contracts/briefing-snapshot.ts';
import { briefingLimits } from '#src/briefing/definitions/briefing-limits/briefing-limits.ts';

const timestampSchema = z.iso.datetime({ offset: true });

export const briefingTriggerSchema = z.enum(['scheduled', 'manual']);

export const briefingStatusSchema = z
  .enum(['succeeded', 'failed', 'skipped_over_budget'])
  .describe(
    '`skipped_over_budget` runs never called the model and cost nothing. `failed` runs may still have cost tokens.',
  );

export const briefingFailureReasonSchema = z
  .enum([
    'ceiling',
    'refused',
    'unreadable',
    'incomplete',
    'provider',
    'over_budget',
  ])
  .describe(
    'Why a failed or skipped run produced no briefing, in a fixed set a page can word safely.',
  );

export const briefingPricesSchema = z
  .object({
    inputUsdPerMTok: z.number().nonnegative(),
    cachedInputUsdPerMTok: z.number().nonnegative(),
    outputUsdPerMTok: z.number().nonnegative(),
  })
  .describe('What the run was charged per million tokens.');

export const briefingParagraphSchema = z
  .array(
    z.object({
      text: z.string(),
      href: z.url().nullable(),
    }),
  )
  .describe('One paragraph as text segments, each optionally a link.');

export const briefingSectionsSchema = z
  .object({
    opening: briefingParagraphSchema,
    actions: z
      .array(briefingParagraphSchema)
      .max(briefingLimits.maxActions)
      .describe('At most three, one sentence each.'),
    closing: briefingParagraphSchema,
  })
  .describe(
    'The briefing’s fixed shape: what changed, what to do, and what the pace says comes next.',
  );

export const briefingRunSchema = z.object({
  id: z.uuid(),
  trigger: briefingTriggerSchema,
  status: briefingStatusSchema,
  startedAt: timestampSchema,
  finishedAt: timestampSchema,
  snapshotAt: timestampSchema
    .nullable()
    .describe('When the data was read. Null for a run skipped over budget.'),
  model: z.string().nullable(),
  tokens: z.object({
    input: z.int().nonnegative(),
    cachedInput: z.int().nonnegative(),
    output: z.int().nonnegative(),
    reasoning: z.int().nonnegative(),
  }),
  costUsd: z.number().nonnegative(),
  prices: briefingPricesSchema.nullable(),
  sourceCounts: briefingCountsSchema.nullable(),
  sections: briefingSectionsSchema
    .nullable()
    .describe(
      'The briefing. Null for a run that wrote none, and for runs from before the briefing had this shape, which keep their `paragraphs`.',
    ),
  paragraphs: z
    .array(briefingParagraphSchema)
    .nullable()
    .describe(
      'A briefing written before it had sections. Null for newer runs.',
    ),
  unknownRefs: z
    .int()
    .nonnegative()
    .describe('Citations in the writer’s text that named no item.'),
  error: z
    .string()
    .nullable()
    .describe(
      'Operator-facing text for why a failed or skipped run produced no briefing. Not for display; show `failureReason` wording instead.',
    ),
  failureReason: briefingFailureReasonSchema
    .nullable()
    .describe(
      'Null for a succeeded run, and for runs stored before the reason was kept.',
    ),
});

export const briefingBudgetSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/u)
    .describe('The budget month, YYYY-MM, in the owner’s time zone.'),
  spentUsd: z
    .number()
    .nonnegative()
    .describe('Spend of every person’s runs this month, failed runs included.'),
  capUsd: z.number().nonnegative(),
  runs: z
    .int()
    .nonnegative()
    .describe(
      'Runs started this month that called the model, failed runs included. Runs skipped over budget are not counted.',
    ),
  reached: z.boolean(),
});

export const briefingsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const briefingRunningSchema = z.object({
  runId: z.string().describe('The workflow id; the same id live events carry.'),
  startedAt: timestampSchema.describe('When the run was queued.'),
});

export const regenerateAcceptedSchema = z.object({
  runId: z
    .string()
    .describe(
      'The run started, or the run already queued or running for this person.',
    ),
});

export const briefingProgressEventSchema = z.object({
  runId: z.string(),
  stage: z.enum(['snapshot', 'writing', 'saving']),
});

export const briefingReadyEventSchema = z.object({
  runId: z.string(),
  briefingId: z.uuid().describe('The stored run, whatever its status.'),
  status: briefingStatusSchema,
});

export const briefingsSchema = z.object({
  configured: z.boolean(),
  latest: briefingRunSchema
    .nullable()
    .describe('The newest succeeded run, kept visible after a later failure.'),
  lastRun: briefingRunSchema
    .nullable()
    .describe('The newest run of any status.'),
  history: z.array(briefingRunSchema).describe('Newest first.'),
  budget: briefingBudgetSchema,
  running: briefingRunningSchema
    .nullable()
    .describe('This person’s run that is queued or in progress, if any.'),
});

export type BriefingRunning = z.infer<typeof briefingRunningSchema>;
export type BriefingProgressEvent = z.infer<typeof briefingProgressEventSchema>;
export type BriefingReadyEvent = z.infer<typeof briefingReadyEventSchema>;
export type BriefingFailureReason = z.infer<typeof briefingFailureReasonSchema>;
export type BriefingRun = z.infer<typeof briefingRunSchema>;
export type BriefingPrices = z.infer<typeof briefingPricesSchema>;
export type BriefingSections = z.infer<typeof briefingSectionsSchema>;
export type BriefingParagraph = z.infer<typeof briefingParagraphSchema>;
export type BriefingBudget = z.infer<typeof briefingBudgetSchema>;
export type Briefings = z.infer<typeof briefingsSchema>;
