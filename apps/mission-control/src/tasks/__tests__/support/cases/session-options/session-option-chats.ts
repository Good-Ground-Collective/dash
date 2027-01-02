import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Chats that have reported lists named by a tag, and chats that ask for them. By default each is Ada's, on her desk bench, with no agent, in `acme/app`. */
export class SessionOptionChats {
  /** A queued chat, which has reported nothing. */
  static async queued(world: TaskWorld, changes: Partial<NewTask> = {}) {
    const task = await TaskQueueing.queue(world, {
      kind: 'chat',
      repository: 'acme/app',
      ...changes,
    });
    return { workspaceId: task.workspaceId, taskId: task.id };
  }

  /** A chat the bench it is queued for has claimed. */
  static async held(world: TaskWorld, changes: Partial<NewTask> = {}) {
    const chat = await SessionOptionChats.queued(world, changes);
    const claimed = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: changes.benchId ?? taskIds.deskBench,
      taskId: chat.taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    return { ...chat, claimId: TaskQueueing.claimIdOf(claimed.task) };
  }

  /** A chat a bench claimed, reported `options` for and paused, which frees the bench's slot. */
  static async reported(
    world: TaskWorld,
    props: {
      options: SessionOptions;
      at?: Date;
      changes?: Partial<NewTask>;
    },
  ) {
    const chat = await SessionOptionChats.held(world, props.changes);

    await world.sessionOptions.store({
      ...chat,
      options: props.options,
      now: props.at ?? new Date('2027-01-01T10:00:00.000Z'),
    });
    await world.tasks.applyUpdate({
      ...chat,
      state: 'resumable',
      sessionId: 'session',
      now: new Date(),
    });
    return chat;
  }

  /** A report of one model and one command, both named `tag`. */
  static report(tag: string): SessionOptions {
    return {
      models: [{ id: tag, name: tag, effortLevels: ['low'] }],
      commands: [{ name: tag, description: '', argumentHint: '', aliases: [] }],
      currentModel: `${tag}-current`,
    };
  }

  /** What another chat is offered of the report tagged `tag`: its lists, and no current model. */
  static borrowed(tag: string): SessionOptions {
    return { ...SessionOptionChats.report(tag), currentModel: null };
  }
}
