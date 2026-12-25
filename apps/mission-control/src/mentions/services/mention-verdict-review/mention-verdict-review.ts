import { z } from 'zod';

import type { FilteredMention } from '#src/mentions/contracts/filtered-mentions.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import type { MentionVerdictOverride } from '#src/mentions/contracts/mention-verdict.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { MentionVerdictRule } from '#src/mentions/definitions/mention-verdict-rule/mention-verdict-rule.ts';
import { MentionNotFoundError } from '#src/mentions/errors.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import type {
  JudgedMention,
  MentionVerdictRepository,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type { MentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import { MentionExcerpt } from '#src/mentions/services/mention-excerpt/mention-excerpt.ts';

const checkingMentionVerdictReviewPropsSchema = z.object({
  verdicts: z.custom<Pick<MentionVerdictRepository, 'recent' | 'override'>>(),
  classification: z.custom<Pick<MentionClassification, 'reconcile'>>(),
  mentions: z.custom<Pick<MentionRepository, 'heldBy'>>(),
});

export interface MentionVerdictReview {
  /** What the classifier judged of the person's mentions in the workspace, newest first, shown or not, so they can check the filter. */
  filtered(props: {
    userId: string;
    workspaceId: string;
  }): Promise<FilteredMention[]>;
  /** Records the person's decision on one of their mentions in the workspace and brings Needs you in line with it at once. It is kept when the mention is judged again after an edit. Throws `MentionNotFoundError` when they hold no such judged mention there. */
  choose(props: {
    userId: string;
    workspaceId: string;
    mentionId: string;
    decision: MentionVerdictOverride;
    now: Date;
  }): Promise<FilteredMention>;
  /** What the Dismiss on a Needs you mention does: applies the same Hide as `choose` to the person's mention in the workspace that the item was raised for, so the item is closed and stays closed when the mention is judged again. Throws `MentionNotFoundError` when they hold no such judged mention there. */
  dismiss(props: {
    userId: string;
    workspaceId: string;
    provider: StoredMention['provider'];
    externalId: string;
    now: Date;
  }): Promise<FilteredMention>;
}

/** Lets a person check the classifier's calls and overrule them. */
export class CheckingMentionVerdictReview implements MentionVerdictReview {
  private readonly verdicts: Pick<
    MentionVerdictRepository,
    'recent' | 'override'
  >;
  private readonly classification: Pick<MentionClassification, 'reconcile'>;
  private readonly mentions: Pick<MentionRepository, 'heldBy'>;

  constructor(props: z.input<typeof checkingMentionVerdictReviewPropsSchema>) {
    const parsed = checkingMentionVerdictReviewPropsSchema.parse(props);
    this.verdicts = parsed.verdicts;
    this.classification = parsed.classification;
    this.mentions = parsed.mentions;
  }

  async filtered(props: {
    userId: string;
    workspaceId: string;
  }): Promise<FilteredMention[]> {
    const judged = await this.verdicts.recent({
      userId: props.userId,
      workspaceId: props.workspaceId,
      limit: mentionClassificationLimits.filteredListSize,
    });
    return judged.map((entry) => CheckingMentionVerdictReview.shownAs(entry));
  }

  async choose(props: {
    userId: string;
    workspaceId: string;
    mentionId: string;
    decision: MentionVerdictOverride;
    now: Date;
  }): Promise<FilteredMention> {
    const judged = await this.verdicts.override({
      userId: props.userId,
      workspaceId: props.workspaceId,
      mentionId: props.mentionId,
      override: props.decision,
      at: props.now,
    });
    if (judged === null) {
      throw new MentionNotFoundError();
    }
    await this.classification.reconcile(judged);
    return CheckingMentionVerdictReview.shownAs(judged);
  }

  async dismiss(props: {
    userId: string;
    workspaceId: string;
    provider: StoredMention['provider'];
    externalId: string;
    now: Date;
  }): Promise<FilteredMention> {
    const mention = await this.mentions.heldBy({
      userId: props.userId,
      workspaceId: props.workspaceId,
      provider: props.provider,
      externalId: props.externalId,
    });
    if (mention === null) {
      throw new MentionNotFoundError();
    }
    return this.choose({
      userId: props.userId,
      workspaceId: props.workspaceId,
      mentionId: mention.id,
      decision: 'hide',
      now: props.now,
    });
  }

  private static shownAs({ mention, verdict }: JudgedMention): FilteredMention {
    return {
      id: mention.id,
      provider: mention.provider,
      author: mention.author.name,
      excerpt: MentionExcerpt.of(mention.text),
      url: mention.url,
      subject: mention.subject,
      mentionedAt: mention.mentionedAt.toISOString(),
      shown: MentionVerdictRule.shown(verdict),
      override: verdict.override,
      verdict: {
        outcome: verdict.outcome,
        fallbackReason: verdict.fallbackReason,
        actionableProbability: verdict.actionableProbability,
        urgency: verdict.urgency,
        model: verdict.model,
        decidedAt: verdict.decidedAt.toISOString(),
      },
    };
  }
}
