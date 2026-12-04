import type {
  MajorBreakReason,
  StoredMajorBreakDecision,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import type { MajorBreakCandidate } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';

const reasonTexts = {
  rule: 'Raised: a watched-check rule covers this workflow',
  repository_watch: 'Raised: the repository is set to watch this workflow',
  no_rule: 'Not raised: no watched-check rule matches this workflow',
  repository_ignored:
    'Not raised: the repository is set to ignore this workflow',
  too_old: 'Not raised: the failing run is older than 7 days',
  in_progress:
    'Not raised: no finished run on the newest commit yet, still running or skipped; nothing new raised',
} satisfies Record<MajorBreakReason, string>;

/** The decisions Dash kept about failing default-branch workflows, each with the rule or reason that decided it. */
export class MajorBreakCandidates {
  static of(
    decisions: readonly StoredMajorBreakDecision[],
  ): MajorBreakCandidate[] {
    return decisions.map((decision) => ({
      source: 'major_break',
      id: [
        decision.connectionId,
        decision.repository,
        decision.workflow,
        decision.runNumber,
        decision.reason,
      ].join(':'),
      subject: `${decision.repository} · ${decision.workflow}`,
      url: decision.runUrl,
      decidedAt: decision.firstDecidedAt.toISOString(),
      outcome: decision.outcome,
      reason: {
        code: decision.reason,
        text: MajorBreakCandidates.text(decision),
      },
      majorBreak: {
        repository: decision.repository,
        workflow: decision.workflow,
        runNumber: decision.runNumber,
        rule: decision.rule,
      },
    }));
  }

  private static text(decision: StoredMajorBreakDecision): string {
    return decision.rule === null
      ? reasonTexts[decision.reason]
      : `Raised: your watched-check rule “${decision.rule.pattern}” in ${decision.rule.repository} matches this workflow`;
  }
}
