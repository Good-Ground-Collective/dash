import { z } from 'zod';

import { needsYouResolvedReasons } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import {
  majorBreakReasonSchema,
  majorBreakRuleSchema,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';

const timestampSchema = z.iso.datetime({ offset: true });

const outcomeSchema = z
  .enum(['raised', 'not_raised'])
  .describe(
    '`raised` is a candidate Needs you holds or held. `not_raised` is one Dash considered and left out.',
  );

const reasonSchema = z.object({
  text: z.string().min(1).describe('The reason in plain words.'),
});

const candidateBaseSchema = z.object({
  id: z.string().min(1),
  subject: z.string().min(1).describe('What the candidate is about.'),
  url: z
    .url({ protocol: /^https?$/u })
    .nullable()
    .describe('Where the candidate is on its provider. `null` for none.'),
  decidedAt: timestampSchema.describe('When Dash first reached the decision.'),
  outcome: outcomeSchema,
});

export const agentQuestionCandidateSchema = candidateBaseSchema.extend({
  source: z.literal('agent_question'),
  reason: reasonSchema.extend({
    code: z
      .enum(['open', ...needsYouResolvedReasons, 'unrecorded'] as const)
      .describe(
        '`open` while the agent is still waiting. A closed question says why: `answered` is the agent leaving needs-input, `unrecorded` is one that closed before Dash kept the reason.',
      ),
  }),
  agent: z
    .object({
      reporterName: z.string().min(1),
      harness: z.string().min(1),
    })
    .nullable()
    .describe('Which agent asked. `null` when its session is gone.'),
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
    threshold: z
      .number()
      .min(0)
      .max(1)
      .describe('The probability from which a judged mention is raised.'),
    fallbackReason: z
      .enum(['not_configured', 'budget_reached', 'failed'])
      .nullable()
      .describe('Why it was not judged. `null` when it was.'),
    override: z
      .enum(['show', 'hide'])
      .nullable()
      .describe('What the person chose. `null` while they have not.'),
  }),
  settingsHref: z
    .string()
    .describe('Where the person can overrule the call in Dash.'),
});

export const majorBreakCandidateSchema = candidateBaseSchema.extend({
  source: z.literal('major_break'),
  reason: reasonSchema.extend({ code: majorBreakReasonSchema }),
  majorBreak: z.object({
    repository: z.string().min(1),
    workflow: z.string().min(1),
    runNumber: z.int().positive(),
    rule: majorBreakRuleSchema
      .nullable()
      .describe('The watched-check rule that matched, when one raised it.'),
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
    .object({ label: z.string().min(1), href: z.string().min(1) })
    .nullable()
    .describe('Where this kind lives now, in Dash. `null` when nowhere.'),
});

/** `GET /needs-you/diagnostics`: every candidate Dash considered for the signed-in person over the window, and what it decided. */
export const needsYouDiagnosticsSchema = z.object({
  windowDays: z.int().positive(),
  mentionThreshold: z
    .number()
    .min(0)
    .max(1)
    .describe(
      'The probability from which a judged mention is raised without the person’s say.',
    ),
  majorBreakRecordingStartedAt: timestampSchema
    .nullable()
    .describe(
      'When Dash first kept a major break decision that is still held. Dash does not keep the runs it turned away from before then. `null` when it has kept none.',
    ),
  summary: z.object({
    agentQuestions: sourceSummarySchema,
    mentions: sourceSummarySchema,
    majorBreaks: sourceSummarySchema,
  }),
  candidates: z
    .array(needsYouCandidateSchema)
    .describe('Newest decision first.'),
  retired: z
    .array(retiredKindSchema)
    .describe('Kinds Needs you no longer raises, counted over the window.'),
});

export type AgentQuestionCandidate = z.infer<
  typeof agentQuestionCandidateSchema
>;
export type MentionCandidate = z.infer<typeof mentionCandidateSchema>;
export type MajorBreakCandidate = z.infer<typeof majorBreakCandidateSchema>;
export type NeedsYouCandidate = z.infer<typeof needsYouCandidateSchema>;
export type RetiredKind = z.infer<typeof retiredKindSchema>;
export type NeedsYouDiagnostics = z.infer<typeof needsYouDiagnosticsSchema>;
