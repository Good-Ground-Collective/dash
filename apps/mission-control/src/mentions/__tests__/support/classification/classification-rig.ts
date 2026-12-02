import { InMemoryMentionVerdicts } from '#src/mentions/__tests__/support/classification/in-memory-mention-verdicts.ts';
import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { MentionDecision } from '#src/mentions/contracts/mention-decision.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { MentionClassificationFailedError } from '#src/mentions/errors.ts';
import type { NewMentionSpend } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import type { MentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import { ClassifierMentionJudge } from '#src/mentions/services/mention-judge/mention-judge.ts';
import { DecidingMentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import type { MentionClassifier } from '#src/mentions/services/mention-classifier/mention-classifier.ts';
import { CheckingMentionVerdictReview } from '#src/mentions/services/mention-verdict-review/mention-verdict-review.ts';

export const classifiedAt = new Date('2026-12-02T10:00:00.000Z');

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

/** A budget that is open or used up as the test says. */
export class FixedMentionBudget implements MentionBudget {
  reached = false;

  async standing() {
    return {
      month: '2026-12',
      spentMicroUsd: 0,
      capMicroUsd: 1000,
      reached: this.reached,
    };
  }
}

/** Mentions, verdicts and Needs you in memory, with the classifier and budget under the test's control. */
export class ClassificationRig {
  readonly mentions = new InMemoryMentions();
  readonly verdicts = new InMemoryMentionVerdicts({ mentions: this.mentions });
  readonly attention = new RecordingMentionAttention();
  readonly spend: NewMentionSpend[] = [];
  readonly classifier = new ScriptedMentionClassifier();
  readonly budget = new FixedMentionBudget();
  readonly classification: DecidingMentionClassification;
  readonly review: CheckingMentionVerdictReview;

  constructor(props: { configured?: boolean } = {}) {
    const configured = props.configured ?? true;
    this.classification = new DecidingMentionClassification({
      mentions: this.mentions,
      verdicts: this.verdicts,
      spend: {
        record: async (spend) => {
          this.spend.push(spend);
        },
      },
      attention: this.attention,
      judging: new ClassifierMentionJudge({
        mentions: this.mentions,
        classifier: configured ? this.classifier : null,
        budget: configured ? this.budget : null,
      }),
    });
    this.review = new CheckingMentionVerdictReview({
      verdicts: this.verdicts,
      classification: this.classification,
    });
  }

  /** Collects a mention for Ada, as the collection does, and answers it as stored. */
  async collect(mention = SyntheticMentions.github()): Promise<StoredMention> {
    await this.mentions.store({
      userId: ada.userId,
      connectionId: null,
      mentions: [mention],
    });
    const stored = this.mentions.kept.find(
      ({ externalId }) => externalId === mention.externalId,
    );
    if (stored === undefined) {
      throw new TypeError('The mention was not stored');
    }
    return stored;
  }

  /** Runs what the workflow runs for the mention: judge, then settle. */
  async classify(mentionId: string, now = classifiedAt): Promise<void> {
    const judged = await this.classification.judge({ mentionId, now });
    if (judged !== null) {
      await this.classification.settle({ mentionId, judged, now });
    }
  }

  async pending(now = classifiedAt): Promise<string[]> {
    return this.classification.pending({ now });
  }
}
