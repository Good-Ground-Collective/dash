import type {
  MentionAttention,
  MentionAttentionSubject,
} from '#src/mentions/services/mention-attention/mention-attention.ts';

/** What `RecordingMentionAttention` holds open for one person. */
export interface RaisedMention {
  userId: string;
  mention: MentionAttentionSubject;
  urgency: number;
}

interface MentionKey {
  userId: string;
  provider: string;
  externalId: string;
}

/** Mentions raised for people, kept by provider id as Needs you keeps them: raising again replaces the earlier, and closing removes. */
export class RecordingMentionAttention implements MentionAttention {
  readonly open: RaisedMention[] = [];
  readonly closed: MentionKey[] = [];

  async raise(props: RaisedMention): Promise<void> {
    this.remove({
      userId: props.userId,
      provider: props.mention.provider,
      externalId: props.mention.externalId,
    });
    this.open.push(props);
  }

  async close(props: MentionKey): Promise<void> {
    this.remove(props);
    this.closed.push(props);
  }

  private remove(key: MentionKey): void {
    const index = this.open.findIndex(
      ({ userId, mention }) =>
        userId === key.userId &&
        mention.provider === key.provider &&
        mention.externalId === key.externalId,
    );
    if (index >= 0) {
      this.open.splice(index, 1);
    }
  }
}
