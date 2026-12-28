import { z } from 'zod';

import { FixedMentionBudget } from '#src/mentions/__tests__/support/classification/fixed-mention-budget.ts';
import { ScriptedMentionClassifier } from '#src/mentions/__tests__/support/classification/scripted-mention-classifier.ts';
import { InMemoryMentionVerdicts } from '#src/mentions/__tests__/support/classification/in-memory-mention-verdicts.ts';
import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import type { NewMentionSpend } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import { DecidingMentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import { CheckingMentionVerdictReview } from '#src/mentions/services/mention-verdict-review/mention-verdict-review.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const classifiedAt = new Date('2026-12-02T10:00:00.000Z');

const classificationRigPropsSchema = z.object({
  configured: z.boolean().default(true),
});

/** Mentions, verdicts and Needs you in memory, with the classifier and budget under the test's control. */
export class ClassificationRig {
  readonly mentions = new InMemoryMentions();
  readonly attention = new RecordingMentionAttention();
  readonly spend: NewMentionSpend[] = [];
  readonly classifier = new ScriptedMentionClassifier();
  readonly budget = new FixedMentionBudget();
  readonly members = new DepartableMembers();
  readonly verdicts = new InMemoryMentionVerdicts({
    mentions: this.mentions,
    members: this.members,
  });
  readonly classification: DecidingMentionClassification;
  readonly review: CheckingMentionVerdictReview;

  constructor(props: z.input<typeof classificationRigPropsSchema> = {}) {
    const { configured } = classificationRigPropsSchema.parse(props);
    this.classification = new DecidingMentionClassification({
      mentions: this.mentions,
      verdicts: this.verdicts,
      spend: {
        record: async (spend) => {
          this.spend.push(spend);
        },
      },
      attention: this.attention,
      workspaces: this.members,
      classifier: configured ? this.classifier : null,
      budget: configured ? this.budget : null,
    });
    this.review = new CheckingMentionVerdictReview({
      verdicts: this.verdicts,
      classification: this.classification,
      mentions: this.mentions,
    });
  }

  /** Collects a mention for Ada in the founding workspace unless another is named, as the collection does, and answers it as stored. */
  async collect(
    mention = SyntheticMentions.github(),
    workspaceId: string = foundingWorkspaceId,
  ): Promise<StoredMention> {
    await this.mentions.store({
      userId: ada.userId,
      workspaceId,
      connectionId: null,
      mentions: [mention],
    });
    const stored = this.mentions.kept.find(
      (held) =>
        held.externalId === mention.externalId &&
        held.workspaceId === workspaceId,
    );
    if (stored === undefined) {
      throw new TypeError('The mention was not stored');
    }
    return stored;
  }

  /** Runs what the workflow runs for the mention: judge, then settle. */
  async classify(mentionId: string, now = classifiedAt): Promise<void> {
    const workspaceId =
      this.mentions.kept.find(({ id }) => id === mentionId)?.workspaceId ??
      foundingWorkspaceId;
    const pending = { mentionId, workspaceId };
    const judged = await this.classification.judge({ ...pending, now });
    if (judged !== null) {
      await this.classification.settle({ ...pending, judged, now });
    }
  }

  async pending(now = classifiedAt): Promise<string[]> {
    const pending = await this.classification.pending({ now });
    return pending.map(({ mentionId }) => mentionId);
  }
}
