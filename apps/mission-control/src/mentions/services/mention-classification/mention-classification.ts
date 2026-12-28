import { z } from 'zod';

import type { MentionJudgment } from '#src/mentions/contracts/mention-judgment.ts';
import type { MentionVerdict } from '#src/mentions/contracts/mention-verdict.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { MentionVerdictRule } from '#src/mentions/definitions/mention-verdict-rule/mention-verdict-rule.ts';
import type { PendingMention } from '#src/mentions/repositories/mention-verdicts/due-mention-query.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import type { MentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import type {
  MentionVerdictRepository,
  NewMentionVerdict,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type { MentionAttention } from '#src/mentions/services/mention-attention/mention-attention.ts';
import type { MentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import type { MentionClassifier } from '#src/mentions/services/mention-classifier/mention-classifier.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  ClassifierMentionJudge,
  type JudgedText,
  type MentionJudge,
} from '#src/mentions/services/mention-judge/mention-judge.ts';

const decidingMentionClassificationPropsSchema = z.object({
  mentions:
    z.custom<
      Pick<MentionRepository, 'find' | 'markClassified' | 'earlierOnSubject'>
    >(),
  verdicts:
    z.custom<Pick<MentionVerdictRepository, 'pending' | 'settle' | 'find'>>(),
  spend: z.custom<Pick<MentionSpendRepository, 'record'>>(),
  attention: z.custom<MentionAttention>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  classifier: z
    .custom<MentionClassifier>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing can be judged.'),
  budget: z
    .custom<MentionBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
});

export interface MentionClassification {
  /** The mentions still to judge, in every workspace, at most one batch. */
  pending(props: { now: Date }): Promise<PendingMention[]>;
  /** Judges the mention as it reads now: with the Decisions API while there is a key and budget left, else without a call. `null` when the mention is gone. Nothing is stored, so a durable step can keep the answer. A model call that fails is an answer, not an error. */
  judge(props: PendingMention & { now: Date }): Promise<JudgedText | null>;
  /** Meters the call, stores the verdict and brings Needs you in line with it: a mention that asks something of the person is raised, one that does not is taken away, and one that could not be judged is raised so nothing is silently lost. For someone who is no longer in the mention's workspace, the call is metered and the verdict stored, but the mention stays to be judged, so Needs you catches up if they rejoin. */
  settle(
    props: PendingMention & { judged: JudgedText; now: Date },
  ): Promise<void>;
  /** Raises or takes away the mention's Needs you item as its verdict says, which is also how the person's override takes effect. Does nothing for someone who is no longer in the mention's workspace; the mention stays. */
  reconcile(props: {
    mention: StoredMention;
    verdict: MentionVerdict;
  }): Promise<void>;
}

/** Settles what judging found of each collected mention, and keeps Needs you to the ones that matter. */
export class DecidingMentionClassification implements MentionClassification {
  private readonly mentions: z.output<
    typeof decidingMentionClassificationPropsSchema
  >['mentions'];
  private readonly verdicts: z.output<
    typeof decidingMentionClassificationPropsSchema
  >['verdicts'];
  private readonly spend: Pick<MentionSpendRepository, 'record'>;
  private readonly attention: MentionAttention;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private readonly judging: MentionJudge;

  constructor(props: z.input<typeof decidingMentionClassificationPropsSchema>) {
    const parsed = decidingMentionClassificationPropsSchema.parse(props);
    this.mentions = parsed.mentions;
    this.verdicts = parsed.verdicts;
    this.spend = parsed.spend;
    this.attention = parsed.attention;
    this.workspaces = parsed.workspaces;
    this.judging = new ClassifierMentionJudge({
      mentions: parsed.mentions,
      classifier: parsed.classifier,
      budget: parsed.budget,
    });
  }

  async pending(props: { now: Date }): Promise<PendingMention[]> {
    return this.verdicts.pending({
      limit: mentionClassificationLimits.pendingBatchSize,
      maxFailedAttempts: mentionClassificationLimits.maxFailedAttempts,
      retryUnjudged: this.judging.isConfigured,
      now: props.now,
    });
  }

  async judge(
    props: PendingMention & { now: Date },
  ): Promise<JudgedText | null> {
    return this.judging.judge(props);
  }

  async settle(
    props: PendingMention & { judged: JudgedText; now: Date },
  ): Promise<void> {
    const mention = await this.mentions.find({
      workspaceId: props.workspaceId,
      id: props.mentionId,
    });
    if (mention === null) {
      return;
    }
    const { judgment } = props.judged;
    await this.meter({ mention, judgment, now: props.now });

    const verdict = await this.verdicts.settle({
      workspaceId: mention.workspaceId,
      mentionId: mention.id,
      verdict: DecidingMentionClassification.verdictOf({
        judgment,
        now: props.now,
      }),
    });
    if (
      judgment.status === 'classified' &&
      (await this.isStillMember(mention))
    ) {
      await this.mentions.markClassified({
        workspaceId: mention.workspaceId,
        id: mention.id,
        text: props.judged.text,
        at: props.now,
      });
    }
    await this.reconcile({ mention, verdict });
  }

  async reconcile(props: {
    mention: StoredMention;
    verdict: MentionVerdict;
  }): Promise<void> {
    const { mention, verdict } = props;
    if (!(await this.isStillMember(mention))) {
      return;
    }
    if (!MentionVerdictRule.shown(verdict)) {
      await this.attention.close({
        userId: mention.userId,
        workspaceId: mention.workspaceId,
        provider: mention.provider,
        externalId: mention.externalId,
      });
      return;
    }
    await this.attention.raise({
      userId: mention.userId,
      workspaceId: mention.workspaceId,
      mention: {
        provider: mention.provider,
        externalId: mention.externalId,
        author: mention.author.name,
        text: mention.text,
        url: mention.url,
        subject: mention.subject,
      },
      urgency: MentionVerdictRule.urgency(verdict),
    });
  }

  private async isStillMember(mention: StoredMention): Promise<boolean> {
    const member = await this.workspaces.membership({
      userId: mention.userId,
      workspaceId: mention.workspaceId,
    });
    return member !== null;
  }

  private async meter(props: {
    mention: StoredMention;
    judgment: MentionJudgment;
    now: Date;
  }): Promise<void> {
    const { judgment } = props;
    if (judgment.status === 'unclassified') {
      return;
    }
    const spent =
      judgment.status === 'classified' ? judgment.decision : judgment.failure;
    await this.spend.record({
      workspaceId: props.mention.workspaceId,
      userId: props.mention.userId,
      mentionId: props.mention.id,
      status: judgment.status,
      model: 'model' in spent ? spent.model : null,
      tokens: spent.tokens,
      costMicroUsd: spent.costMicroUsd,
      spentAt: props.now,
    });
  }

  private static verdictOf(props: {
    judgment: MentionJudgment;
    now: Date;
  }): NewMentionVerdict {
    const { judgment, now } = props;
    if (judgment.status === 'classified') {
      const { decision } = judgment;
      return {
        outcome: 'classified',
        actionableProbability: decision.actionableProbability,
        urgencyScore: decision.urgencyScore,
        urgency: decision.urgency,
        urgencyProbabilities: decision.urgencyProbabilities,
        model: decision.model,
        decidedAt: now,
      };
    }
    return {
      outcome: 'unclassified',
      fallbackReason: judgment.status === 'failed' ? 'failed' : judgment.reason,
      decidedAt: now,
    };
  }
}
