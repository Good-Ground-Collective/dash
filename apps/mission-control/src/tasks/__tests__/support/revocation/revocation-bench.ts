import { z } from 'zod';

import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskFinishProps } from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { EndingTaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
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

const revocationBenchPropsSchema = z.object({
  world: z.custom<RevocationWorld>(),
});

/** Ada's desk bench and the sweep, over the world's database. */
export class RevocationBench {
  readonly queue: LeasedBenchTaskQueue;
  private readonly sweeping: EndingTaskSweep;
  private readonly world: RevocationWorld;
  private removed = '';
  private kept = '';

  constructor(props: z.input<typeof revocationBenchPropsSchema>) {
    const { world } = revocationBenchPropsSchema.parse(props);
    this.world = world;
    const { store, announcements } = world;
    const capabilities = new CapableBenches();
    capabilities.allowChat(taskIds.deskBench);
    capabilities.allowPersonal(taskIds.deskBench);
    capabilities.allowAgents(taskIds.deskBench);
    this.queue = new LeasedBenchTaskQueue({
      tasks: store.tasks,
      slots: new StoredBenchSlots({ repository: store.benchSlots }),
      benchSettings: store.benchSettings,
      announcements,
      messages: store.chatMessages,
      chatTasks: store.chatTasks,
      capabilities,
      ...store.claudeTokens.queueServices,
    });
    this.sweeping = new EndingTaskSweep({
      tasks: store.tasks,
      chatTasks: store.chatTasks,
      messages: store.chatMessages,
      principals: new DrizzleServicePrincipalRepository({
        database: store.database,
      }),
      announcements,
    });
  }

  /** Sweeps as of a moment after every lease given so far has lapsed, or as of now. */
  sweep(when: 'after the lease' | 'now' = 'after the lease') {
    const later = when === 'now' ? 0 : taskLimits.leaseTtlMs + 1000;
    return this.sweeping.run({ now: new Date(Date.now() + later) });
  }

  renew(task: Task) {
    return this.queue.renew({
      workspaceId: foundingWorkspaceId,
      ...this.holding(task),
    });
  }

  resumable(task: Task) {
    return this.queue.update({
      workspaceId: foundingWorkspaceId,
      ...this.holding(task),
      state: 'resumable',
      sessionId: 'session-1',
    });
  }

  finish(task: Task, ending: Pick<TaskFinishProps, 'outcome' | 'failure'>) {
    return this.queue.finish({
      workspaceId: foundingWorkspaceId,
      ...this.holding(task),
      ...ending,
    });
  }

  /** A claim of the only token Ada had, which is removed once a second one was added. */
  async revoked(kind: 'research' | 'chat' | 'mission'): Promise<Task> {
    const task = await this.world.claimed({
      kind: kind === 'research' ? 'research' : 'chat',
      mission: kind === 'mission' ? mission : undefined,
    });
    this.kept = await this.world.store.claudeTokens.hold();
    await this.world.triggers.tokens.remove({
      ownerUserId: taskIds.ada,
      id: this.removed,
    });
    return task;
  }

  /** What a claim made after `revoked` records. */
  claimedOnKept() {
    return {
      claudeTokenId: this.kept,
      credentialsRevokedAt: null,
      failureReason: null,
    };
  }

  private holding(task: Task) {
    return {
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId: TaskQueueing.claimIdOf(task),
    };
  }

  /** A bench for a world where Ada holds the one token `revoked` removes. */
  static async holdingOneToken(
    world: RevocationWorld,
  ): Promise<RevocationBench> {
    const bench = new RevocationBench({ world });
    bench.removed = await world.store.claudeTokens.hold();
    return bench;
  }
}
