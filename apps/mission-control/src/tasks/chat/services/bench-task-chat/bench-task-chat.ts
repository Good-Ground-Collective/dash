import { z } from 'zod';

import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionRunControl } from '#src/tasks/contracts/task-mission.ts';
import type {
  ChatMessage,
  ChatMessageTake,
  NewTranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { TaskLeaseLostError, TaskNotChatError } from '#src/tasks/errors.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { TaskChatEvents } from '#src/tasks/services/task-live-updates/task-live-updates.ts';

const fencedBenchTaskChatPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'held'>>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'takeInterrupt'>>(),
  messages: z.custom<TaskChatMessageRepository>(),
  transcript: z.custom<Pick<TaskTranscriptRepository, 'store'>>(),
  events: z.custom<TaskChatEvents>(),
  controls: z.custom<Pick<MissionRunControlRepository, 'take'>>(),
  announcements: z.custom<TaskAnnouncements>(),
  sessionOptions: z.custom<Pick<TaskSessionOptionsRepository, 'store'>>(),
});

/** The claim a bench holds a chat under. */
interface ChatClaim extends BenchPlace {
  taskId: string;
  claimId: string;
}

/** What one read of a chat's messages hands its bench. */
export interface ServedChat {
  messages: ChatMessage[];
  interrupt: boolean;
  control: MissionRunControl | null;
}

export interface BenchTaskChat {
  /**
   * The messages the bench has not acknowledged, in order and only those to be read at once
   * when `take` is `urgent`, each marked as served, whether the owner asked the chat to stop what
   * it is doing, and the pause, resume or stop of a mission, under either `take`. The interrupt and
   * the control are told once; the messages are told again until acknowledged.
   * Rejects with `TaskLeaseLostError` when the claim is not the bench's, and with
   * `TaskNotChatError` for a task that is not a chat.
   */
  serve(props: ChatClaim & { take: ChatMessageTake }): Promise<ServedChat>;
  /**
   * Marks the messages the bench handed to the agent as delivered, so they are not told again, and
   * tells the chat's workspace which were newly delivered. Rejects as `serve` does.
   */
  acknowledge(props: ChatClaim & { messageIds: string[] }): Promise<void>;
  /** Stores the agent's finished lines, ignoring any line whose number the task already holds from the same claim (a later claim of a resumed chat numbers its own lines), and tells the owner there are new ones. Lines must be stored, and messages acknowledged, before the bench reports `resumable`: once it has, the claim is released and both are refused with `TaskLeaseLostError` (`TASK_LEASE_LOST`). Does not renew the lease. Rejects as `serve` does. */
  storeEntries(
    props: ChatClaim & { entries: NewTranscriptEntry[] },
  ): Promise<void>;
  /** Stores the models, commands and current model the chat's session reports, replacing the report before, and tells the workspace. The report stays when the claim is released. Does not renew the lease. Rejects as `serve` does. */
  reportSessionOptions(
    props: ChatClaim & { options: SessionOptions },
  ): Promise<void>;
  /** Tells the owner, and no one else, the text the agent just wrote. Nothing is stored, and the lease is not renewed. Rejects as `serve` does. */
  publishDelta(props: ChatClaim & { text: string }): Promise<void>;
}

/** The bench's side of a chat. Every call is fenced by the claim id, so a bench whose claim lapsed cannot read the chat's messages or write to the transcript. */
export class FencedBenchTaskChat implements BenchTaskChat {
  private readonly tasks: Pick<TaskRepository, 'held'>;
  private readonly chatTasks: Pick<ChatTaskRepository, 'takeInterrupt'>;
  private readonly messages: TaskChatMessageRepository;
  private readonly transcript: Pick<TaskTranscriptRepository, 'store'>;
  private readonly events: TaskChatEvents;
  private readonly controls: Pick<MissionRunControlRepository, 'take'>;
  private readonly announcements: TaskAnnouncements;
  private readonly sessionOptions: Pick<TaskSessionOptionsRepository, 'store'>;

  constructor(props: z.input<typeof fencedBenchTaskChatPropsSchema>) {
    const parsed = fencedBenchTaskChatPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.chatTasks = parsed.chatTasks;
    this.messages = parsed.messages;
    this.transcript = parsed.transcript;
    this.events = parsed.events;
    this.controls = parsed.controls;
    this.announcements = parsed.announcements;
    this.sessionOptions = parsed.sessionOptions;
  }

  async serve(
    props: ChatClaim & { take: ChatMessageTake },
  ): Promise<ServedChat> {
    const task = await this.holding(props);
    return {
      messages: await this.messages.serve({
        workspaceId: task.workspaceId,
        taskId: task.id,
        take: props.take,
        now: new Date(),
      }),
      interrupt: await this.chatTasks.takeInterrupt({
        workspaceId: task.workspaceId,
        taskId: task.id,
        claimId: props.claimId,
      }),
      control: await this.takeControl({ task, claimId: props.claimId }),
    };
  }

  async acknowledge(
    props: ChatClaim & { messageIds: string[] },
  ): Promise<void> {
    const task = await this.holding(props);
    const delivered = await this.messages.acknowledge({
      workspaceId: task.workspaceId,
      taskId: task.id,
      ids: props.messageIds,
      now: new Date(),
    });
    if (delivered.length > 0) {
      this.events.messagesDelivered({
        task,
        seqs: delivered
          .map((message) => message.seq)
          .toSorted((left, right) => left - right),
      });
    }
  }

  async storeEntries(
    props: ChatClaim & { entries: NewTranscriptEntry[] },
  ): Promise<void> {
    const task = await this.holding(props);
    const stored = await this.transcript.store({
      workspaceId: task.workspaceId,
      taskId: task.id,
      claimId: props.claimId,
      entries: props.entries,
      now: new Date(),
    });

    const newest = stored.at(-1);
    if (newest !== undefined) {
      this.events.transcriptUpdated({ task, seq: newest.seq });
    }
  }

  async reportSessionOptions(
    props: ChatClaim & { options: SessionOptions },
  ): Promise<void> {
    const task = await this.holding(props);

    const stored = await this.sessionOptions.store({
      workspaceId: task.workspaceId,
      taskId: task.id,
      claimId: props.claimId,
      options: props.options,
      now: new Date(),
    });
    if (!stored) {
      throw new TaskLeaseLostError({ taskId: task.id });
    }
    this.events.sessionOptionsUpdated({ task });
  }

  async publishDelta(props: ChatClaim & { text: string }): Promise<void> {
    const task = await this.holding(props);
    this.events.textDelta({ task, text: props.text });
  }

  /** A `stop` changes nothing the owner sees, so only a pause or resume is announced. */
  private async takeControl(props: {
    task: Task;
    claimId: string;
  }): Promise<MissionRunControl | null> {
    if (props.task.mission === null) {
      return null;
    }
    const now = new Date();
    const served = await this.controls.take({
      workspaceId: props.task.workspaceId,
      taskId: props.task.id,
      claimId: props.claimId,
      now,
    });
    if (served !== null && served.control !== 'stop') {
      await this.announcements.announce({ task: served.task, now });
    }
    return served?.control ?? null;
  }

  private async holding(props: ChatClaim): Promise<Task> {
    const held = await this.tasks.held(props);
    const task = held.find(
      (candidate) =>
        candidate.id === props.taskId && candidate.claimId === props.claimId,
    );
    if (task === undefined) {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    if (task.kind !== 'chat') {
      throw new TaskNotChatError({ taskId: props.taskId });
    }
    return task;
  }
}
