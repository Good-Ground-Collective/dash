import { z } from 'zod';

export const majorBreakOutcomes = ['raised', 'not_raised'] as const;

export const majorBreakReasons = [
  'rule',
  'repository_watch',
  'no_rule',
  'repository_ignored',
  'too_old',
  'already_open',
  'in_progress',
] as const;

export const majorBreakOutcomeSchema = z.enum(majorBreakOutcomes);

export const majorBreakReasonSchema = z
  .enum(majorBreakReasons)
  .describe(
    'Why Dash decided as it did. `rule` and `repository_watch` raise it: a watched-check rule covers the workflow, or the repository says to watch it. `no_rule`: no rule covers it. `repository_ignored`: the repository says to ignore it. `too_old`: its failing run is older than a break stays open for. `already_open`: the workflow’s break is already open from an earlier run, so this run adds nothing. `in_progress`: an open break was left as it is because the newest run has not finished.',
  );

export const majorBreakRuleSchema = z.object({
  repository: z.string().min(1).describe('The rule’s repository pattern.'),
  pattern: z.string().min(1).describe('The rule’s workflow name pattern.'),
});

export type MajorBreakOutcome = z.infer<typeof majorBreakOutcomeSchema>;
export type MajorBreakReason = z.infer<typeof majorBreakReasonSchema>;
export type MajorBreakRule = z.infer<typeof majorBreakRuleSchema>;

/** What Dash decided about one workflow failing on its repository's default branch, as one read of a connection showed it. */
export interface MajorBreakDecision {
  repository: string;
  workflow: string;
  branch: string;
  runNumber: number;
  runUrl: string;
  /** When the run last changed. `null` for a decision about an open break the read showed no run for. */
  ranAt: Date | null;
  outcome: MajorBreakOutcome;
  reason: MajorBreakReason;
  /** The watched-check rule that matched, when the reason is `rule`. */
  rule: MajorBreakRule | null;
}

/** A decision as it is kept, with when it was first and last reached. */
export interface StoredMajorBreakDecision extends MajorBreakDecision {
  connectionId: string;
  firstDecidedAt: Date;
  decidedAt: Date;
}
