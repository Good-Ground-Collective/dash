import type { MentionVerdict } from '#src/mentions/contracts/mention-verdict.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';

/** When a judged mention is put in front of the person. */
export class MentionVerdictRule {
  /** Whether the person is shown the mention. What they decided wins; otherwise a mention the classifier judged to ask something of them at 0.7 or more is shown, and one it could not judge is shown too, so nothing is silently lost. */
  static shown(
    verdict: Pick<
      MentionVerdict,
      'override' | 'outcome' | 'actionableProbability'
    >,
  ): boolean {
    if (verdict.override !== null) {
      return verdict.override === 'show';
    }
    if (verdict.outcome === 'unclassified') {
      return true;
    }
    return (
      (verdict.actionableProbability ?? 0) >=
      mentionClassificationLimits.actionableThreshold
    );
  }

  /** How urgent the mention is, 1 to 5, or the middle when it was not judged. */
  static urgency(verdict: Pick<MentionVerdict, 'urgency'>): number {
    return verdict.urgency ?? mentionClassificationLimits.fallbackUrgency;
  }
}
