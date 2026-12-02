import type {
  MentionNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type {
  MentionItemChange,
  MentionItemSubject,
  NeedsYouItemMentions,
} from '#src/agents/repositories/needs-you-items/needs-you-item-mentions.ts';

interface MentionItemKey {
  userId: string;
  provider: string;
  externalId: string;
}

/** The `mention` items kept in a list shared with `InMemoryNeedsYouItems`, held open once per person and mention as the Drizzle repository holds them. */
export class InMemoryMentionItems implements NeedsYouItemMentions {
  private readonly keys = new Map<string, MentionItemKey>();
  private readonly items: NeedsYouItem[];

  constructor(props: { items: NeedsYouItem[] }) {
    this.items = props.items;
  }

  /** Whether the item is a mention raised for the person. */
  isFor(props: { id: string; userId: string }): boolean {
    return this.keys.get(props.id)?.userId === props.userId;
  }

  async raise(props: {
    userId: string;
    mention: MentionItemSubject;
  }): Promise<MentionItemChange | null> {
    const { mention } = props;
    const shown = {
      provider: mention.provider,
      externalId: mention.externalId,
      author: mention.author,
      excerpt: mention.excerpt,
      url: mention.url,
      subject: mention.subject,
      urgency: mention.urgency,
    };
    const index = this.openIndex({ ...props, ...mention });
    const open = this.items[index];

    if (open?.kind === 'mention') {
      if (JSON.stringify(open.mention) === JSON.stringify(shown)) return null;
      const item: MentionNeedsYouItem = { ...open, mention: shown };
      this.items[index] = item;
      return { item, isNew: false };
    }

    const item: MentionNeedsYouItem = {
      id: crypto.randomUUID(),
      kind: 'mention',
      mention: shown,
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    this.keys.set(item.id, {
      userId: props.userId,
      provider: mention.provider,
      externalId: mention.externalId,
    });
    return { item, isNew: true };
  }

  async resolve(props: MentionItemKey): Promise<MentionNeedsYouItem[]> {
    const index = this.openIndex(props);
    const open = this.items[index];
    if (open?.kind !== 'mention') return [];

    const item: MentionNeedsYouItem = {
      ...open,
      resolvedAt: new Date().toISOString(),
    };
    this.items[index] = item;
    return [item];
  }

  private openIndex(key: MentionItemKey): number {
    return this.items.findIndex((item) => {
      const held = this.keys.get(item.id);
      return (
        item.kind === 'mention' &&
        item.resolvedAt === null &&
        held?.userId === key.userId &&
        held.provider === key.provider &&
        held.externalId === key.externalId
      );
    });
  }
}
