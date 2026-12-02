import { z } from 'zod';

import { briefingLimits } from '#src/briefing/definitions/briefing-limits/briefing-limits.ts';
import { BriefingSentences } from '#src/briefing/services/briefing-sentences/briefing-sentences.ts';
import {
  openAiPricesSchema,
  openAiTokensSchema,
} from '#src/spend/contracts/openai-spend.ts';

export const briefingSegmentSchema = z.object({
  text: z.string().min(1),
  url: z
    .url()
    .nullable()
    .describe(
      'The URL of the snapshot item the text cites. Taken from the snapshot, never from the model.',
    ),
});

export const briefingParagraphSchema = z.object({
  segments: z.array(briefingSegmentSchema).min(1),
});

const openingSchema = briefingParagraphSchema.refine(
  ({ segments }) =>
    BriefingSentences.isWithin({
      segments,
      ...briefingLimits.openingSentences,
    }),
  {
    message: `Expected ${briefingLimits.openingSentences.min} to ${briefingLimits.openingSentences.max} sentences`,
  },
);
const closingSchema = z
  .object({ segments: z.array(briefingSegmentSchema) })
  .refine(
    ({ segments }) =>
      BriefingSentences.isWithin({
        segments,
        ...briefingLimits.closingSentences,
      }),
    {
      message: `Expected ${briefingLimits.closingSentences.min} to ${briefingLimits.closingSentences.max} sentences`,
    },
  );
const actionSchema = briefingParagraphSchema.refine(
  ({ segments }) =>
    BriefingSentences.isWithin({
      segments,
      ...briefingLimits.actionSentences,
    }),
  {
    message: `Expected ${briefingLimits.actionSentences.min} to ${briefingLimits.actionSentences.max} sentences`,
  },
);

/** The briefing's fixed shape: what changed, what to do about it, and what the pace says comes next. The closing is left out when the model had nothing usable to say. */
export const briefingWrittenTextSchema = z.object({
  opening: openingSchema,
  actions: z.array(actionSchema).max(briefingLimits.maxActions),
  closing: closingSchema,
});

/** One run of the briefing writer: the text with its links, and what the run used and cost. */
export const briefingWrittenSchema = briefingWrittenTextSchema.extend({
  unknownRefs: z
    .int()
    .nonnegative()
    .describe('How many cited refs were not in the snapshot.'),
  model: z.string(),
  tokens: openAiTokensSchema,
  costMicroUsd: z.int().nonnegative(),
  prices: openAiPricesSchema,
});

export type BriefingParagraph = z.infer<typeof briefingParagraphSchema>;
export type BriefingWritten = z.infer<typeof briefingWrittenSchema>;
export type BriefingWrittenText = z.infer<typeof briefingWrittenTextSchema>;
export type BriefingLinkedText = Pick<
  BriefingWritten,
  'opening' | 'actions' | 'closing' | 'unknownRefs'
>;
