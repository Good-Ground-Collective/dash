import { z } from 'zod';

export const reviewPickFailureReasonSchema = z.enum([
  'ceiling',
  'refused',
  'unreadable',
  'incomplete',
  'provider',
]);

export const reviewPickLineSchema = z.object({
  kind: z.enum(['context', 'added', 'removed']),
  text: z.string(),
});

/** One hunk worth a read, with the text of its first lines kept so the panel never reads the diff again. */
export const reviewPickSchema = z.object({
  path: z.string(),
  hunkId: z.string(),
  header: z.string(),
  newStart: z.int().nonnegative(),
  newEnd: z.int().nonnegative(),
  reason: z.string(),
  lines: z.array(reviewPickLineSchema),
  moreLines: z
    .int()
    .nonnegative()
    .describe('How many lines of the hunk are left out of `lines`.'),
});

export const reviewPickSetStatusSchema = z.enum(['picked', 'empty', 'failed']);

export const reviewPickSetSchema = z.object({
  nodeId: z.string().describe('The GitHub node id of the pull request.'),
  headSha: z.string().describe('The head commit the lines were picked at.'),
  status: reviewPickSetStatusSchema,
  picks: z.array(reviewPickSchema),
  truncated: z
    .boolean()
    .describe('Whether the model saw only part of the diff.'),
  dropped: z
    .int()
    .nonnegative()
    .describe('How many of the model’s picks were not kept.'),
  model: z.string().nullable(),
  failure: reviewPickFailureReasonSchema.nullable(),
  pickedAt: z.date(),
});

export type ReviewPickFailureReason = z.infer<
  typeof reviewPickFailureReasonSchema
>;
export type ReviewPickLine = z.infer<typeof reviewPickLineSchema>;
export type ReviewPick = z.infer<typeof reviewPickSchema>;
export type ReviewPickSetStatus = z.infer<typeof reviewPickSetStatusSchema>;
export type ReviewPickSet = z.infer<typeof reviewPickSetSchema>;
