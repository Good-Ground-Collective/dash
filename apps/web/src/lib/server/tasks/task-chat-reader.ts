import type { TaskChatReads } from '#lib/api/tasks/http-task-chat.ts';
import type {
  ChatTask,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';

/** A chat as its page first shows it, or `failed` when Mission Control didn't send it. */
export type TaskChatState =
  | { status: 'loaded'; task: ChatTask; entries: TranscriptEntry[] }
  | { status: 'failed' };

/** Reads a chat task with the whole transcript so far, for the thread page. */
export class TaskChatReader {
  /** A failed read is a state, not an error, so the rest of the page still shows. */
  static async read(props: {
    client: TaskChatReads;
    taskId: string;
  }): Promise<TaskChatState> {
    const { client, taskId } = props;
    try {
      const [task, entries] = await Promise.all([
        client.chat({ taskId }),
        client.transcriptAfter({ taskId, afterSeq: 0 }),
      ]);
      return { status: 'loaded', task, entries };
    } catch (error) {
      console.warn(
        `Mission Control did not send the chat ${taskId}: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }
}
