import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

const outcomeSchema = z.enum(['raised', 'not_raised']);

const candidateBaseSchema = z.object({
  id: z.string().min(1),
  subject: z
    .string()
    .min(1)
    .describe(
      'What the candidate is about, which is untrusted text to show as plain text.',
    ),
  url: z
    .url({ protocol: /^https?$/u })
    .nullable()
    .describe('Where the candidate is on its provider. `null` for none.'),
  decidedAt: timestampSchema.describe('When Dash first reached the decision.'),
  outcome: outcomeSchema,
});

const reasonSchema = z.object({
  text: z.string().min(1).describe('The reason in plain words.'),
});

export const agentQuestionCandidateSchema = candidateBaseSchema.extend({
  source: z.literal('agent_question'),
  reason: reasonSchema.extend({
    code: z.enum([
      'open',
      'answered',
      'session_ended',
      'resumed',
      'session_lost',
      'dismissed',
      'unrecorded',
    ]),
  }),
  agent: z
    .object({ reporterName: z.string().min(1), harness: z.string().min(1) })
    .nullable(),
});

export const mentionCandidateSchema = candidateBaseSchema.extend({
  source: z.literal('mention'),
  reason: reasonSchema.extend({
    code: z.enum([
      'override_show',
      'override_hide',
      'unjudged_not_configured',
      'unjudged_budget_reached',
      'unjudged_failed',
      'above_threshold',
      'below_threshold',
    ]),
  }),
  mention: z.object({
    provider: z.string().min(1).describe('`github` or `jira`.'),
    author: z.string().min(1),
    probability: z
      .number()
      .min(0)
      .max(1)
      .nullable()
      .describe('The classifier’s probability that it needs the person.'),
    threshold: z.number().min(0).max(1),
    fallbackReason: z
      .enum(['not_configured', 'budget_reached', 'failed'])
      .nullable(),
    override: z.enum(['show', 'hide']).nullable(),
  }),
  settingsHref: z
    .string()
    .startsWith('/')
    .describe('Where the person can overrule the call in Dash.'),
});

export const majorBreakCandidateSchema = candidateBaseSchema.extend({
  source: z.literal('major_break'),
  reason: reasonSchema.extend({
    code: z.enum([
      'rule',
      'repository_watch',
      'no_rule',
      'repository_ignored',
      'too_old',
      'already_open',
      'in_progress',
    ]),
  }),
  majorBreak: z.object({
    repository: z.string().min(1),
    workflow: z.string().min(1),
    runNumber: z.int().positive(),
    rule: z
      .object({ repository: z.string().min(1), pattern: z.string().min(1) })
      .nullable(),
  }),
});

export const needsYouCandidateSchema = z.discriminatedUnion('source', [
  agentQuestionCandidateSchema,
  mentionCandidateSchema,
  majorBreakCandidateSchema,
]);

const sourceSummarySchema = z.object({
  considered: z.int().nonnegative(),
  raised: z.int().nonnegative(),
});

export const retiredKindSchema = z.object({
  kind: z.enum([
    'review_requests',
    'failing_checks',
    'lost_agents',
    'jira_due',
    'orphaned_objectives',
  ]),
  label: z.string().min(1),
  count: z.int().nonnegative(),
  reason: z.string().min(1),
  link: z
    .object({
      label: z.string().min(1),
      href: z.string().startsWith('/'),
    })
    .nullable()
    .describe('Where this kind lives now, in Dash.'),
});

/** `GET /needs-you/diagnostics` on Mission Control. */
export const needsYouDiagnosticsSchema = z.object({
  windowDays: z.int().positive(),
  mentionThreshold: z.number().min(0).max(1),
  majorBreakRecordingStartedAt: timestampSchema
    .nullable()
    .describe(
      'When Dash first kept a major break decision that is still held. `null` when it has kept none.',
    ),
  summary: z.object({
    agentQuestions: sourceSummarySchema,
    mentions: sourceSummarySchema,
    majorBreaks: sourceSummarySchema,
  }),
  candidates: z
    .array(needsYouCandidateSchema)
    .describe('Newest decision first.'),
  retired: z.array(retiredKindSchema),
});

export type NeedsYouCandidate = z.infer<typeof needsYouCandidateSchema>;
export type MentionCandidate = z.infer<typeof mentionCandidateSchema>;
export type MajorBreakCandidate = z.infer<typeof majorBreakCandidateSchema>;
export type AgentQuestionCandidate = z.infer<
  typeof agentQuestionCandidateSchema
>;
export type RetiredKind = z.infer<typeof retiredKindSchema>;
export type SourceSummary = z.infer<typeof sourceSummarySchema>;
export type NeedsYouDiagnostics = z.infer<typeof needsYouDiagnosticsSchema>;
