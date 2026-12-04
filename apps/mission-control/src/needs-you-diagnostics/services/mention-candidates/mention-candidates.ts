import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { MentionVerdictRule } from '#src/mentions/definitions/mention-verdict-rule/mention-verdict-rule.ts';
import type { JudgedMention } from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type { MentionCandidate } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';

const unjudgedBecause = {
  not_configured: 'Dash has no OpenAI key to judge mentions with',
  budget_reached: 'the month’s budget for judging mentions was used up',
  failed:
    'the call to judge it failed; Dash retries a few times before giving up',
} as const;

/** Mentions the classifier judged, or could not, with the call that kept each in or out of Needs you. */
export class MentionCandidates {
  static of(judged: readonly JudgedMention[]): MentionCandidate[] {
    const threshold = mentionClassificationLimits.actionableThreshold;
    return judged.map(({ mention, verdict }) => ({
      source: 'mention',
      id: mention.id,
      subject: mention.subject,
      url: mention.url,
      decidedAt: MentionCandidates.decidedAt(verdict).toISOString(),
      outcome: MentionVerdictRule.shown(verdict) ? 'raised' : 'not_raised',
      reason: MentionCandidates.reason({
        verdict,
        shown: MentionVerdictRule.shown(verdict),
        threshold,
      }),
      mention: {
        provider: mention.provider,
        author: mention.author.name,
        probability: verdict.actionableProbability,
        threshold,
        fallbackReason: verdict.fallbackReason,
        override: verdict.override,
      },
      settingsHref: '/settings/filtered-mentions',
    }));
  }

  private static reason(props: {
    verdict: JudgedMention['verdict'];
    shown: boolean;
    threshold: number;
  }): MentionCandidate['reason'] {
    const { verdict } = props;
    if (verdict.override === 'show') {
      return { code: 'override_show', text: 'You chose Show anyway' };
    }
    if (verdict.override === 'hide') {
      return { code: 'override_hide', text: 'You chose Hide' };
    }
    if (verdict.outcome === 'unclassified' && verdict.fallbackReason !== null) {
      return {
        code: `unjudged_${verdict.fallbackReason}`,
        text: `Raised without a judgment: ${unjudgedBecause[verdict.fallbackReason]}`,
      };
    }

    const probability = MentionCandidates.percent({
      probability: verdict.actionableProbability ?? 0,
      threshold: props.threshold,
    });
    const threshold = `${String(Math.round(props.threshold * 100))}%`;
    return props.shown
      ? {
          code: 'above_threshold',
          text: `Judged ${probability} likely to need you, at or above the ${threshold} threshold`,
        }
      : {
          code: 'below_threshold',
          text: `Judged ${probability} likely to need you, below the ${threshold} threshold`,
        };
  }

  /** The person's override is the effective decision when they made one. */
  private static decidedAt(verdict: JudgedMention['verdict']): Date {
    return verdict.override === null
      ? verdict.decidedAt
      : (verdict.overriddenAt ?? verdict.decidedAt);
  }

  /** Rounded to a whole percent, but never as much as the threshold when below it, so “70%” is never shown as below “the 70% threshold”. */
  private static percent(props: {
    probability: number;
    threshold: number;
  }): string {
    const rounded = Math.round(props.probability * 100);
    const shown =
      props.probability < props.threshold
        ? Math.min(rounded, Math.ceil(props.threshold * 100) - 1)
        : rounded;
    return `${String(shown)}%`;
  }
}
