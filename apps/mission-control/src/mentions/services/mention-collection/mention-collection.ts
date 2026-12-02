import type { Mention } from '@dash/integrations-core';
import { z } from 'zod';

import type { DroppedMention } from '#src/mentions/contracts/mention-rule.ts';
import type { MentionRecipient } from '#src/mentions/contracts/mention-recipient.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import type { MentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';

const storingMentionCollectionPropsSchema = z.object({
  filter: z.custom<MentionNoiseFilter>(),
  mentions: z.custom<MentionRepository>(),
});

/** What collecting a batch of mentions came to. */
export interface CollectedMentions {
  stored: number;
  dropped: DroppedMention[];
}

/** Where mentions read for a person end up: the noise rules first, then whatever survives is kept for the classifier. Nothing is shown to the person here. */
export interface MentionCollection {
  collect(props: {
    recipient: MentionRecipient;
    mentions: readonly Mention[];
    now: Date;
  }): Promise<CollectedMentions>;
}

/** Keeps each mention that survives the noise rules once per person, however many times it is read. */
export class StoringMentionCollection implements MentionCollection {
  private readonly filter: MentionNoiseFilter;
  private readonly mentions: MentionRepository;

  constructor(props: z.input<typeof storingMentionCollectionPropsSchema>) {
    const parsed = storingMentionCollectionPropsSchema.parse(props);
    this.filter = parsed.filter;
    this.mentions = parsed.mentions;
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
      connectionId: props.recipient.connectionId,
      mentions: kept,
    });
    return { stored, dropped };
  }
}
