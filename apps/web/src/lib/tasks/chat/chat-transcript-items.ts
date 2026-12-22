import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import type { ChatArtifactCard } from '#lib/tasks/chat/chat-artifact-cards.ts';

/** One thing the transcript draws: a stored line, or the card of an artifact published between lines. */
export type ChatTranscriptItem =
  | { kind: 'line'; key: string; entry: TranscriptEntry }
  | { kind: 'artifact'; key: string; card: ChatArtifactCard };

/** The order a chat reads in once its artifacts sit among its lines. */
export class ChatTranscriptItems {
  /** `entries` in the order given, each card after the last line stored at or before the time it was published, or ahead of every line when it came before them all. Cards that share a place read oldest first. */
  static of(props: {
    entries: readonly TranscriptEntry[];
    cards: readonly ChatArtifactCard[];
  }): ChatTranscriptItem[] {
    const times = props.entries.map(({ createdAt }) => Date.parse(createdAt));
    const placed = props.cards
      .toSorted((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime())
      .map((card) => ({
        card,
        after: times.findLastIndex(
          (time) => time <= card.publishedAt.getTime(),
        ),
      }));
    const cardsAfter = (index: number): ChatTranscriptItem[] =>
      placed
        .filter(({ after }) => after === index)
        .map(({ card }) => ({ kind: 'artifact', key: card.id, card }));

    return [
      ...cardsAfter(-1),
      ...props.entries.flatMap((entry, index): ChatTranscriptItem[] => [
        { kind: 'line', key: entry.id, entry },
        ...cardsAfter(index),
      ]),
    ];
  }
}
