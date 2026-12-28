import { z } from 'zod';

import type { MentionJudgment } from '#src/mentions/contracts/mention-judgment.ts';
import { MentionClassificationFailedError } from '#src/mentions/errors.ts';
import type { PendingMention } from '#src/mentions/repositories/mention-verdicts/due-mention-query.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import type { MentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import type { MentionClassifier } from '#src/mentions/services/mention-classifier/mention-classifier.ts';
import { MentionDecisionInput } from '#src/mentions/services/mention-decision-input/mention-decision-input.ts';

const classifierMentionJudgePropsSchema = z.object({
  mentions: z.custom<Pick<MentionRepository, 'find' | 'earlierOnSubject'>>(),
  classifier: z
    .custom<MentionClassifier>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing can be judged.'),
  budget: z
    .custom<MentionBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
});

/** The text that was judged and how it went. The text is kept so an edit that lands meanwhile is judged again. */
export interface JudgedText {
  text: string;
  judgment: MentionJudgment;
}

/** Judges one collected mention as it reads now, without storing anything. */
export interface MentionJudge {
  /** Whether mentions are judged at all, which takes an OpenAI key. */
  readonly isConfigured: boolean;
  /** The text as judged and how it went, or `null` when the mention is gone. */
  judge(props: PendingMention & { now: Date }): Promise<JudgedText | null>;
}

/** Judges a mention by asking the classifier, with the person's latest earlier mention on the same subject for context. Without a key, with the month's budget used up, or when the call fails, it says so instead of judging, and the mention is shown unjudged. */
export class ClassifierMentionJudge implements MentionJudge {
  /** Whether mentions are judged at all, which takes an OpenAI key. */
  readonly isConfigured: boolean;
  private readonly mentions: Pick<
    MentionRepository,
    'find' | 'earlierOnSubject'
  >;
  private readonly classifier: MentionClassifier | null;
  private readonly budget: MentionBudget | null;

  constructor(props: z.input<typeof classifierMentionJudgePropsSchema>) {
    const parsed = classifierMentionJudgePropsSchema.parse(props);
    this.mentions = parsed.mentions;
    this.classifier = parsed.classifier;
    this.budget = parsed.budget;
    this.isConfigured = parsed.classifier !== null;
  }

  /** Judges the mention as it reads now: with the Decisions API while there is a key and budget left, else without a call. `null` when the mention is gone. Nothing is stored, so a durable step can keep the answer. A model call that fails is an answer, not an error. */
  async judge(
    props: PendingMention & { now: Date },
  ): Promise<JudgedText | null> {
    const mention = await this.mentions.find({
      workspaceId: props.workspaceId,
      id: props.mentionId,
    });
    if (mention === null) {
      return null;
    }
    const { classifier, budget } = this;
    if (classifier === null || budget === null) {
      return {
        text: mention.text,
        judgment: { status: 'unclassified', reason: 'not_configured' },
      };
    }
    const standing = await budget.standing({ now: props.now });
    if (standing.reached) {
      return {
        text: mention.text,
        judgment: { status: 'unclassified', reason: 'budget_reached' },
      };
    }

    const earlierMention = await this.mentions.earlierOnSubject({
      userId: mention.userId,
      workspaceId: mention.workspaceId,
      subject: mention.subject,
      before: mention.mentionedAt,
      excluding: mention.id,
    });
    const input = MentionDecisionInput.of({ mention, earlierMention });
    try {
      return {
        text: mention.text,
        judgment: {
          status: 'classified',
          decision: await classifier.classify(input),
        },
      };
    } catch (error) {
      if (!(error instanceof MentionClassificationFailedError)) {
        throw error;
      }
      return {
        text: mention.text,
        judgment: {
          status: 'failed',
          failure: {
            reason: error.reason,
            model: error.model,
            tokens: error.tokens,
            costMicroUsd: error.costMicroUsd,
          },
        },
      };
    }
  }
}
