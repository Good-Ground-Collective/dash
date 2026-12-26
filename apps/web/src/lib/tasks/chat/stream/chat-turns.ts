import type { ChatTranscriptItem } from '#lib/tasks/chat/chat-transcript-items.ts';
import type { UnsentMessage } from '#lib/tasks/chat/task-chat.svelte.ts';

/**
 * One thing a chat shows: a stored line or artifact card, a message still on its way, or the text
 * the agent is writing now.
 */
export type ChatStreamItem =
  | ChatTranscriptItem
  | { kind: 'unsent'; key: string; message: UnsentMessage }
  | { kind: 'streaming'; key: string; text: string };

/** What one side of a chat said and did before the other side spoke again. */
export interface ChatTurn {
  speaker: 'owner' | 'agent';
  key: string;
  items: ChatStreamItem[];
}

/** A chat read as turns, so the agent is named once for everything it did in a row. */
export class ChatTurns {
  /**
   * `items`, then the messages on their way, then the text being written, folded into turns in
   * that order. Tool lines and artifact cards belong to the agent. An agent turn keeps its key
   * when lines join it.
   */
  static of(props: {
    items: readonly ChatTranscriptItem[];
    unsent: readonly UnsentMessage[];
    streaming: string;
  }): ChatTurn[] {
    const all: ChatStreamItem[] = [
      ...props.items,
      ...props.unsent.map((message): ChatStreamItem => ({
        kind: 'unsent',
        key: `unsent-${String(message.key)}`,
        message,
      })),
    ];
    if (props.streaming !== '') {
      all.push({ kind: 'streaming', key: 'streaming', text: props.streaming });
    }

    const turns: ChatTurn[] = [];
    for (const item of all) {
      const speaker = ChatTurns.speakerOf(item);
      const open = turns.at(-1);
      if (open?.speaker === speaker) {
        open.items.push(item);
      } else {
        const key =
          speaker === 'owner' ? item.key : `after-${open?.key ?? 'opening'}`;
        turns.push({ speaker, key, items: [item] });
      }
    }
    return turns;
  }

  private static speakerOf(item: ChatStreamItem): ChatTurn['speaker'] {
    if (item.kind === 'unsent') return 'owner';
    return item.kind === 'line' && item.entry.role === 'owner'
      ? 'owner'
      : 'agent';
  }
}
