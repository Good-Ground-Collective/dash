import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatArtifactItems } from '#lib/tasks/chat/__tests__/support/chat-artifact-items.ts';
import { ChatArtifactCards } from '#lib/tasks/chat/chat-artifact-cards.ts';
import { ChatTranscriptItems } from '#lib/tasks/chat/chat-transcript-items.ts';

/**
 * A transcript of three lines, stored a minute apart from 09:01, with cards published and questions
 * asked among them.
 */
export class ChatTranscriptDrawing {
  static readonly LINES: readonly TranscriptEntry[] = [1, 2, 3].map((seq) => ({
    id: `a0000000-0000-4000-8000-00000000000${String(seq)}`,
    seq,
    role: 'agent',
    text: `Line ${String(seq)}`,
    toolName: null,
    imageIds: [],
    createdAt: `2026-12-06T09:0${String(seq)}:00.000Z`,
    deliveredAt: null,
  }));

  /**
   * What is drawn, in order, lines as `L<seq>`, cards as `A<n>` and questions as `Q<n>`, for cards
   * published at `times` and questions asked at `asked`, each numbered as given.
   */
  static order(
    times: readonly string[],
    lines: readonly TranscriptEntry[] = ChatTranscriptDrawing.LINES,
    asked: readonly string[] = [],
  ): string[] {
    return ChatTranscriptItems.of({
      entries: lines,
      cards: times.map((reportedAt, index) =>
        ChatArtifactCards.of({
          item: ChatArtifactItems.of({ n: index + 1, reportedAt }),
          detail: null,
        }),
      ),
      questions: asked.map((askedAt, index) => ({
        questionId: `Q${String(index + 1)}`,
        askedAt,
        status: 'open',
        header: 'Cache',
        text: 'Where should the cache live?',
        answer: null,
      })),
    }).map((item) => {
      if (item.kind === 'line') return `L${String(item.entry.seq)}`;
      if (item.kind === 'question') return item.question.questionId;
      return item.card.title.replace('Artifact ', 'A');
    });
  }
}
