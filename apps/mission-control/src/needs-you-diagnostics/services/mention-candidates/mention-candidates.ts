import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { MentionVerdictRule } from '#src/mentions/definitions/mention-verdict-rule/mention-verdict-rule.ts';
import type { JudgedMention } from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type { MentionCandidate } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';

const unjudgedBecause = {
  not_configured: 'Dash has no OpenAI key to judge mentions with',
  budget_reached: 'the month’s budget for judging mentions was used up',
  failed: 'the call to judge it failed and will be tried again',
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
      decidedAt: verdict.decidedAt.toISOString(),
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

    const probability = MentionCandidates.percent(
      verdict.actionableProbability ?? 0,
    );
    const threshold = MentionCandidates.percent(props.threshold);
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

  private static percent(probability: number): string {
    return `${Math.round(probability * 100)}%`;
  }
}
