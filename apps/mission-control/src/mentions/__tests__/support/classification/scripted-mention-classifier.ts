import type { MentionDecision } from '#src/mentions/contracts/mention-decision.ts';
import { MentionClassificationFailedError } from '#src/mentions/errors.ts';
import type { MentionClassifier } from '#src/mentions/services/mention-classifier/mention-classifier.ts';

/** A classifier that answers from a script, and remembers what it was asked. */
export class ScriptedMentionClassifier implements MentionClassifier {
  readonly inputs: string[] = [];
  private readonly answers: (
    MentionDecision | MentionClassificationFailedError
  )[] = [];

  answer(props: {
    actionable: number;
    urgency: number;
    costMicroUsd?: number;
  }): this {
    this.answers.push({
      model: 'gpt-6-luna',
      actionableProbability: props.actionable,
      urgencyScore: props.urgency - 1,
      urgency: props.urgency,
      urgencyProbabilities: null,
      tokens: { input: 900, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: props.costMicroUsd ?? 90,
    });
    return this;
  }

  fail(reason: 'refused' | 'unreadable' | 'provider' = 'provider'): this {
    this.answers.push(
      new MentionClassificationFailedError({
        reason,
        model: null,
        tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
        costMicroUsd: 0,
      }),
    );
    return this;
  }

  async classify(input: string): Promise<MentionDecision> {
    this.inputs.push(input);
    const next = this.answers.shift();
    if (next === undefined) {
      throw new TypeError('No answer scripted for the call');
    }
    if (next instanceof MentionClassificationFailedError) {
      throw next;
    }
    return next;
  }

  worstCaseCostMicroUsd(): number {
    return 1;
  }
}
