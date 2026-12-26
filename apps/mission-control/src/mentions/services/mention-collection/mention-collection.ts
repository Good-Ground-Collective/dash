import type { Mention } from '@dash/integrations-core';
import { z } from 'zod';

import type { ForgottenMention } from '#src/mentions/contracts/forgotten-mention.ts';
import type { DroppedMention } from '#src/mentions/contracts/mention-rule.ts';
import type { MentionRecipient } from '#src/mentions/contracts/mention-recipient.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import type { MentionAttention } from '#src/mentions/services/mention-attention/mention-attention.ts';
import type { MentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';

const storingMentionCollectionPropsSchema = z.object({
  filter: z.custom<MentionNoiseFilter>(),
  mentions: z.custom<MentionRepository>(),
  attention: z
    .custom<Pick<MentionAttention, 'close'>>()
    .describe(
      'Where a mention that was raised is taken back when a later version of it no longer names the person.',
    ),
});

/** What collecting a batch of mentions came to. */
export interface CollectedMentions {
  stored: number;
  dropped: DroppedMention[];
  /** Stored mentions deleted because the version just read no longer names the person. Anything raised from one of them must be closed too. */
  forgotten: ForgottenMention[];
}

/** The rules that say a later version no longer names the person, so a stored earlier version is retracted. Other rules drop a mention for who wrote it or when, which says nothing about an earlier version. */
const retractingRuleIds: readonly string[] = ['not-mentioned', 'quoted-only'];

/** Where mentions read for a person end up: the noise rules first, then whatever survives is kept for the classifier. Nothing is shown to the person here. */
export interface MentionCollection {
  collect(props: {
    recipient: MentionRecipient;
    mentions: readonly Mention[];
    now: Date;
  }): Promise<CollectedMentions>;
}

/** Keeps each mention that survives the noise rules once per person in the recipient's workspace, however many times it is read, and takes back from Needs you any mention whose later version no longer names the person. */
export class StoringMentionCollection implements MentionCollection {
  private readonly filter: MentionNoiseFilter;
  private readonly mentions: MentionRepository;
  private readonly attention: Pick<MentionAttention, 'close'>;

  constructor(props: z.input<typeof storingMentionCollectionPropsSchema>) {
    const parsed = storingMentionCollectionPropsSchema.parse(props);
    this.filter = parsed.filter;
    this.mentions = parsed.mentions;
    this.attention = parsed.attention;
  }

  async collect(props: {
    recipient: MentionRecipient;
    mentions: readonly Mention[];
    now: Date;
  }): Promise<CollectedMentions> {
    const { kept, dropped } = this.filter.apply({
      mentions: props.mentions,
      recipient: props.recipient,
      now: props.now,
    });
    const stored = await this.mentions.store({
      userId: props.recipient.userId,
      workspaceId: props.recipient.workspaceId,
      connectionId: props.recipient.connectionId,
      mentions: kept,
    });
    const forgotten = await this.forget(props.recipient, dropped);
    for (const { provider, externalId } of forgotten) {
      await this.attention.close({
        userId: props.recipient.userId,
        workspaceId: props.recipient.workspaceId,
        provider,
        externalId,
      });
    }
    return { stored, dropped, forgotten };
  }

  private async forget(
    recipient: MentionRecipient,
    dropped: readonly DroppedMention[],
  ): Promise<ForgottenMention[]> {
    const retracted = dropped.filter(({ ruleId }) =>
      retractingRuleIds.includes(ruleId),
    );
    const providers = new Set(retracted.map(({ mention }) => mention.provider));
    const forgotten: ForgottenMention[] = [];
    for (const provider of providers) {
      const removed = await this.mentions.forget({
        userId: recipient.userId,
        workspaceId: recipient.workspaceId,
        provider,
        externalIds: retracted
          .filter(({ mention }) => mention.provider === provider)
          .map(({ mention }) => mention.externalId),
      });
      forgotten.push(
        ...removed.map((externalId) => ({ provider, externalId })),
      );
    }
    return forgotten;
  }
}
