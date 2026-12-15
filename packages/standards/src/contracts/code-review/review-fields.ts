import { z } from 'zod';

/** The wire contract is shared with GitHub Actions, so its keys stay snake_case. */
export const reviewContractVersion = 1;

export const reviewSchemaRevision = 1;

export const reviewOutcomes = [
  'APPROVED',
  'CHANGES_NEEDED',
  'ESCALATE',
  'INCOMPLETE',
] as const;

export const reviewCategories = [
  'security',
  'correctness',
  'data',
  'deployment',
  'design',
  'testing',
  'performance',
  'readability',
  'docs',
] as const;

export const reviewActionLabels = [
  'issue',
  'todo',
  'suggestion',
  'question',
  'chore',
  'nitpick',
  'typo',
  'polish',
] as const;

export const reviewInformationLabels = ['praise', 'note', 'thought'] as const;

export const reviewSeverities = [
  'critical',
  'major',
  'minor',
  'trivial',
] as const;

export const reviewWithdrawalBases = [
  'incorrect',
  'no_longer_applicable',
  'dismissed',
] as const;

export const reviewOutcomeSchema = z.enum(reviewOutcomes);

export const reviewFindingIdSchema = z.string().regex(/^f-[a-f0-9]{10}$/);

export const reviewHeadShaSchema = z.string().regex(/^[a-f0-9]{40}$/);

/** A repository-relative path: not rooted, no backslash, no `.` or `..` segment, no control character. */
export const reviewPathSchema = z
  .string()
  .max(400)
  .regex(/^(?!\/)(?!.*\\)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\p{Cc}]*$/u);

export const reviewTextSchema = z.string().min(1).max(16000);

export const reviewLineTextSchema = z
  .string()
  .min(1)
  .max(400)
  .regex(/^[^\r\n]+$/);

const positiveIdSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const httpsUrlSchema = z.url().regex(/^https:\/\//);

export const reviewCategorySchema = z.enum(reviewCategories);

export const reviewActionLabelSchema = z.enum(reviewActionLabels);

export const reviewInformationLabelSchema = z.enum(reviewInformationLabels);

export const reviewSeveritySchema = z.enum(reviewSeverities);

export const reviewWithdrawalBasisSchema = z.enum(reviewWithdrawalBases);

export const reviewDecisionOptionsSchema = z
  .array(
    z.strictObject({
      id: z.string().regex(/^[a-z][a-z0-9-]{0,79}$/),
      description: reviewTextSchema,
    }),
  )
  .min(2);

const findingFields = {
  path: reviewPathSchema,
  line: z.number().int().nonnegative(),
  start_line: z.number().int().positive().optional(),
  category: reviewCategorySchema.optional(),
  subject: reviewLineTextSchema,
  discussion: reviewTextSchema,
  related_finding_id: reviewFindingIdSchema.optional(),
};

/** The fields of a finding that asks for a fix or a clarification. */
export const reviewActionFields = {
  ...findingFields,
  label: reviewActionLabelSchema,
  type: z.enum(['fix', 'clarify']),
  blocking: z.boolean(),
  severity: reviewSeveritySchema,
  details: reviewTextSchema,
  resolved_when: reviewTextSchema,
};

/** The fields of a finding that asks someone to decide between options. */
export const reviewDecisionFields = {
  ...reviewActionFields,
  type: z.literal('decide'),
  decision_owner: reviewLineTextSchema,
  decision_options: reviewDecisionOptionsSchema,
};

/** The fields of a finding that only informs, such as praise. It never blocks. */
export const reviewInformationFields = {
  ...findingFields,
  label: reviewInformationLabelSchema,
  blocking: z.literal(false),
  details: reviewTextSchema.optional(),
};

export const reviewNewFindingSchema = z.union([
  z.strictObject(reviewActionFields),
  z.strictObject(reviewDecisionFields),
  z.strictObject(reviewInformationFields),
]);

export const reviewActionableFindingSchema = z.union([
  z.strictObject({ ...reviewActionFields, id: reviewFindingIdSchema }),
  z.strictObject({ ...reviewDecisionFields, id: reviewFindingIdSchema }),
]);

export const reviewStoredFindingSchema = z.union([
  ...reviewActionableFindingSchema.options,
  z.strictObject({ ...reviewInformationFields, id: reviewFindingIdSchema }),
]);

export const reviewEvidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('github_comment'),
    comment_id: positiveIdSchema,
    url: httpsUrlSchema,
  }),
  z.strictObject({
    kind: z.literal('code'),
    commit_sha: reviewHeadShaSchema,
    path: reviewPathSchema.min(1),
    line: z.number().int().positive(),
  }),
  z.strictObject({ kind: z.literal('commit'), sha: reviewHeadShaSchema }),
  z.strictObject({
    kind: z.literal('check_run'),
    check_run_id: positiveIdSchema,
    commit_sha: reviewHeadShaSchema,
  }),
  z.strictObject({ kind: z.literal('document'), url: httpsUrlSchema }),
  z.strictObject({
    kind: z.literal('verification'),
    commit_sha: reviewHeadShaSchema,
    command: reviewTextSchema,
    result: z.literal('passed'),
    report_url: httpsUrlSchema,
  }),
  z.strictObject({
    kind: z.literal('thread_resolution'),
    thread_id: z.string().min(1),
    author_id: positiveIdSchema,
  }),
]);

export const reviewDecisionAnswerSchema = z.strictObject({
  comment_id: positiveIdSchema,
  author_id: positiveIdSchema,
  option_id: z.string().min(1),
});

/** The fields of a prior finding's transition that every status shares. */
export const reviewTransitionFields = {
  id: reviewFindingIdSchema,
  reason: reviewTextSchema,
  reply: reviewTextSchema.optional(),
  decision: reviewDecisionAnswerSchema.optional(),
};

export const reviewPriorFindingSchema = z.union([
  z.strictObject({
    ...reviewTransitionFields,
    status: z.literal('resolved'),
    evidence: z.array(reviewEvidenceSchema).min(1),
  }),
  z.strictObject({
    ...reviewTransitionFields,
    status: z.literal('withdrawn'),
    evidence: z.array(reviewEvidenceSchema).min(1),
    withdrawal_basis: reviewWithdrawalBasisSchema,
  }),
  z.strictObject({
    ...reviewTransitionFields,
    status: z.literal('still_open'),
    evidence: z.array(reviewEvidenceSchema).optional(),
    updated_finding: reviewActionableFindingSchema.optional(),
  }),
]);

/** The fields of a review other than its findings. */
export const reviewFields = {
  contract_version: z.literal(reviewContractVersion),
  schema_revision: z.literal(reviewSchemaRevision),
  head_sha: reviewHeadShaSchema,
  review_complete: z.boolean(),
  incomplete_reason: z.string().max(16000).optional(),
  summary: reviewTextSchema,
  outcome: reviewOutcomeSchema,
  outcome_reason: reviewTextSchema,
  remaining_risk: reviewTextSchema,
  extensions: z.record(z.string(), z.json()).optional(),
};
