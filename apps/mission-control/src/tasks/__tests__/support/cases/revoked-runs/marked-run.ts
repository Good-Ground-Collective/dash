import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskFinishProps } from '#src/tasks/contracts/task-operations.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const mission = {
  objectiveId: 'I_epic',
  scopeKind: 'epic' as const,
  scopeId: '12',
  settings: {
    trustedLogins: ['octocat'],
    baseBranch: 'main',
    ticketsInFlight: 1,
    sandbox: 'container' as const,
  },
};

/** A run of Ada's, claimed at second 0 on her desk bench and marked at second 10. */
export class MarkedRun {
  readonly task: Task;
  private readonly world: TaskWorld;

  private constructor(props: { world: TaskWorld; task: Task }) {
    this.world = props.world;
    this.task = props.task;
  }

  get claimId(): string {
    return TaskQueueing.claimIdOf(this.task);
  }

  async stored(): Promise<Task | null> {
    return this.world.tasks.find({
      workspaceId: foundingWorkspaceId,
      taskId: this.task.id,
    });
  }

  finish(ending: Pick<TaskFinishProps, 'outcome' | 'failure' | 'sessionId'>) {
    return this.world.tasks.finish({
      workspaceId: foundingWorkspaceId,
      ...ending,
      benchId: taskIds.deskBench,
      taskId: this.task.id,
      claimId: this.claimId,
      now: TaskFixtures.after(20),
    });
  }

  reportResumable() {
    return this.world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId: this.task.id,
      claimId: this.claimId,
      state: 'resumable',
      sessionId: 'session-1',
      now: TaskFixtures.after(20),
    });
  }

  async askToCancel(revoked = false): Promise<void> {
    await this.world.tasks.requestCancel({
      workspaceId: foundingWorkspaceId,
      taskId: this.task.id,
      now: TaskFixtures.after(15),
      revoked,
    });
  }

  static async of(
    world: TaskWorld,
    kind: 'research' | 'chat' | 'mission',
  ): Promise<MarkedRun> {
    const run = await MarkedRun.unmarked(world, kind);
    await world.revokeRunsOf({
      userId: taskIds.ada,
      now: TaskFixtures.after(10),
    });
    return run;
  }

  /** The same run with nothing revoked. */
  static async unmarked(
    world: TaskWorld,
    kind: 'research' | 'chat' | 'mission',
  ): Promise<MarkedRun> {
    const queued = await TaskQueueing.queue(world, {
      kind: kind === 'research' ? 'research' : 'chat',
      mission: kind === 'mission' ? mission : undefined,
    });
    const claimed = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: queued.id,
      now: TaskFixtures.after(0),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    return new MarkedRun({ world, task: claimed.task });
  }
}
