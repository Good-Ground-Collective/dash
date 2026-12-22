import { z } from 'zod';
import type { ArtifactLibraryReads } from '#lib/api/artifacts/http-artifact-library.ts';
import type { ArtifactLibraryDetail } from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';
import {
  type ChatArtifactCard,
  ChatArtifactCards,
} from '#lib/tasks/chat/chat-artifact-cards.ts';
import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';

export const chatArtifactsSveltePropsSchema = z.object({
  taskId: z.uuid().describe('The chat whose agent published the artifacts.'),
  library: z.custom<ArtifactLibraryReads>(
    (value) => value instanceof Object && 'list' in value && 'find' in value,
  ),
});

export type ChatArtifactsSvelteProps = z.input<
  typeof chatArtifactsSveltePropsSchema
>;

/** The most cards a chat shows. */
const cardsMax = 8;

/**
 * The artifacts the chat's own agent published, as cards, newest first. Mission Control narrows the library to the chat's agent session, so no other agent's artifacts show. Cards are read when the stream opens, whenever a line is stored in this chat, which is when an agent that has just published says so, and whenever the chat's open questions change. A question opens and closes on an artifact that is already published, so which question shows each one is read again every time. Read the properties inside a reactive scope.
 */
export class ChatArtifactsSvelte {
  private readonly taskId: string;
  private readonly library: ArtifactLibraryReads;
  private shown = $state.raw<readonly ChatArtifactCard[]>([]);
  private reads = 0;
  private askedKey: string | null = null;

  constructor(props: ChatArtifactsSvelteProps) {
    const valid = chatArtifactsSveltePropsSchema.parse(props);
    this.taskId = valid.taskId;
    this.library = valid.library;
  }

  /** The cards, newest first. */
  get cards(): readonly ChatArtifactCard[] {
    return this.shown;
  }

  /** Follows this chat's stored lines, and reads whenever the stream opens. Returns the function that stops following. */
  follow(stream: LiveEventStream): () => void {
    return stream.subscribe({
      definition: TaskChatLiveEvents.TRANSCRIPT_UPDATED,
      onEvent: ({ taskId }) => {
        if (taskId === this.taskId) void this.refresh();
      },
      onOpen: () => void this.refresh(),
    });
  }

  /** Reads the cards again when the questions the chat is waiting on differ from the last ones told. The first ones told are only remembered, since opening the stream reads the cards. */
  async questionsChanged(questionIds: readonly string[]): Promise<void> {
    const key = questionIds.toSorted().join(' ');
    const changed = this.askedKey !== null && key !== this.askedKey;
    this.askedKey = key;
    if (changed) await this.refresh();
  }

  /** Reads what the chat's agent has published. A read that fails, or that a later read has overtaken, leaves the cards as they were. */
  async refresh(): Promise<void> {
    const read = ++this.reads;
    try {
      const { artifacts } = await this.library.list({
        taskId: this.taskId,
        limit: cardsMax,
      });
      const cards = await Promise.all(
        artifacts.slice(0, cardsMax).map(async (item) =>
          ChatArtifactCards.of({
            item,
            detail: await this.detailOf(item.artifactId),
          }),
        ),
      );
      if (read === this.reads) this.shown = cards;
    } catch {
      return;
    }
  }

  private async detailOf(
    artifactId: string,
  ): Promise<ArtifactLibraryDetail | null> {
    try {
      return await this.library.find({ artifactId });
    } catch {
      return null;
    }
  }
}
