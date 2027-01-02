import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskChatEvents } from '#src/tasks/services/task-live-updates/task-live-updates.ts';

/** Chat events that keep what a test's services published. */
export class RecordedTaskChatEvents implements TaskChatEvents {
  readonly transcriptUpdates: { taskId: string; seq: number }[] = [];
  readonly textDeltas: { taskId: string; text: string }[] = [];

  readonly deliveries: { taskId: string; seqs: number[] }[] = [];
  readonly edits: { taskId: string; seq: number }[] = [];
  readonly sessionOptionUpdates: { taskId: string }[] = [];

  sessionOptionsUpdated(props: { task: Task }): void {
    this.sessionOptionUpdates.push({ taskId: props.task.id });
  }

  messagesDelivered(props: { task: Task; seqs: number[] }): void {
    this.deliveries.push({ taskId: props.task.id, seqs: props.seqs });
  }

  messageEdited(props: { task: Task; seq: number }): void {
    this.edits.push({ taskId: props.task.id, seq: props.seq });
  }

  transcriptUpdated(props: { task: Task; seq: number }): void {
    this.transcriptUpdates.push({ taskId: props.task.id, seq: props.seq });
  }

  textDelta(props: { task: Task; text: string }): void {
    this.textDeltas.push({ taskId: props.task.id, text: props.text });
  }
}
