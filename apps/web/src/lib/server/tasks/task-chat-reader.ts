import type { TaskChatReads } from '#lib/api/tasks/http-task-chat.ts';
import type {
  ChatTask,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';

/** A chat task as its page first shows it, or `failed` when Mission Control didn't send it. */
export type TaskChatState =
  { status: 'loaded'; task: ChatTask } | { status: 'failed' };

/** The stored lines of one chat task, or `failed` when Mission Control didn't send them. */
export type TaskTranscriptState =
  | { status: 'loaded'; taskId: string; entries: TranscriptEntry[] }
  | { status: 'failed' };

/** Reads a chat task, and its transcript, for the thread page. A failed read is a state, not an error, so the rest of the page still shows. */
export class TaskChatReader {
  static async read(props: {
    client: TaskChatReads;
    taskId: string;
  }): Promise<TaskChatState> {
    const { client, taskId } = props;
    try {
      return { status: 'loaded', task: await client.chat({ taskId }) };
    } catch (error) {
      console.warn(
        `Mission Control did not send the chat ${taskId}: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }

  /** The whole transcript so far. */
  static async transcript(props: {
    client: TaskChatReads;
    taskId: string;
  }): Promise<TaskTranscriptState> {
    const { client, taskId } = props;
    try {
      const entries = await client.transcriptAfter({ taskId, afterSeq: 0 });
      return { status: 'loaded', taskId, entries };
    } catch (error) {
      console.warn(
        `Mission Control did not send the transcript of ${taskId}: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }
}
