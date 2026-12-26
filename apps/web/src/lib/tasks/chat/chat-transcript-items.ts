import type {
  ChatQuestion,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';
import type { ChatArtifactCard } from '#lib/tasks/chat/chat-artifact-cards.ts';

/**
 * One thing the transcript draws: a stored line, or the card of an artifact published or a question
 * asked between lines.
 */
export type ChatTranscriptItem =
  | { kind: 'line'; key: string; entry: TranscriptEntry }
  | { kind: 'artifact'; key: string; card: ChatArtifactCard }
  | { kind: 'question'; key: string; question: ChatQuestion };

/**
 * The order a chat reads in once its artifacts and questions sit among its lines.
 */
export class ChatTranscriptItems {
  /**
   * `entries` in the order given, each card and question after the last line stored at or before
   * the time it was published or asked, or ahead of every line when it came before them all. Those
   * that share a place read oldest first.
   */
  static of(props: {
    entries: readonly TranscriptEntry[];
    cards: readonly ChatArtifactCard[];
    questions?: readonly ChatQuestion[];
  }): ChatTranscriptItem[] {
    const times = props.entries.map(({ createdAt }) => Date.parse(createdAt));
    const between: { at: number; item: ChatTranscriptItem }[] = [
      ...props.cards.map((card) => ({
        at: card.publishedAt.getTime(),
        item: { kind: 'artifact' as const, key: card.id, card },
      })),
      ...(props.questions ?? []).map((question) => ({
        at: Date.parse(question.askedAt),
        item: {
          kind: 'question' as const,
          key: question.questionId,
          question,
        },
      })),
    ];
    const placed = between
      .toSorted((a, b) => a.at - b.at)
      .map(({ at, item }) => ({
        item,
        after: times.findLastIndex((time) => time <= at),
      }));
    const itemsAfter = (index: number): ChatTranscriptItem[] =>
      placed.filter(({ after }) => after === index).map(({ item }) => item);

    return [
      ...itemsAfter(-1),
      ...props.entries.flatMap((entry, index): ChatTranscriptItem[] => [
        { kind: 'line', key: entry.id, entry },
        ...itemsAfter(index),
      ]),
    ];
  }
}
