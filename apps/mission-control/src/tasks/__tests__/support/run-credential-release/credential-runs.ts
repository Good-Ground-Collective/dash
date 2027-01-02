import { z } from 'zod';

import type {
  BenchTasksHarness,
  PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const credentialRunsPropsSchema = z.object({
  harness: z.custom<BenchTasksHarness>(),
  bench: z.custom<PairedBench>(),
});

const answerBodySchema = z.record(z.string(), z.json());

/** Runs that one bench holds, and its requests for their credentials. */
export class CredentialRuns {
  private readonly harness: BenchTasksHarness;
  private readonly bench: PairedBench;

  constructor(props: z.input<typeof credentialRunsPropsSchema>) {
    const parsed = credentialRunsPropsSchema.parse(props);
    this.harness = parsed.harness;
    this.bench = parsed.bench;
  }

  /**
   * A task of an agent's, or of no agent's, that the bench claimed at `claimedAt`. The bench's
   * pairer starts it and asks for it unless `starterUserId` or `authorUserId` say otherwise.
   * `plugins` are the agent profile's, and `changes` what else the task is.
   */
  async claimed(
    props: {
      agent?: boolean;
      identity?: boolean;
      claimedAt?: Date;
      starterUserId?: string;
      authorUserId?: string;
      plugins?: string[];
      changes?: Partial<NewTask>;
    } = {},
  ) {
    const { world } = this.harness;
    const ownerUserId = props.starterUserId ?? this.harness.ownerUserId;
    const benchId = this.bench.principalId;
    let agentId: string | null = null;
    if (props.agent ?? true) {
      const agent: Parameters<typeof this.harness.agentRuns.agent>[0] = {
        ownerUserId,
        identity: props.identity ?? true,
      };
      if (props.plugins !== undefined) {
        agent.plugins = props.plugins;
      }
      agentId = await this.harness.agentRuns.agent(agent);
      await this.harness.agentRuns.claudeTokens.lend({
        agentId,
        ownerUserId,
      });
    }

    const changes: Partial<NewTask> = {
      ...props.changes,
      benchId,
      ownerUserId,
      agentId,
    };
    if (props.authorUserId !== undefined) {
      changes.authorUserId = props.authorUserId;
    }
    const queued = await TaskQueueing.queue(world, changes);
    await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId,
      taskId: queued.id,
      now: props.claimedAt ?? new Date(),
    });
    const task = await this.harness.stored(queued.id);

    return {
      taskId: task.id,
      agentId,
      claimId: TaskQueueing.claimIdOf(task),
      claudeTokenId: task.claudeTokenId,
    };
  }

  /** Asks as `bench`, the holder unless said otherwise, naming `benchId` in the path. */
  async fetch(props: {
    taskId: string;
    claimId: string;
    bench?: PairedBench;
    benchId?: string;
  }) {
    const bench = props.bench ?? this.bench;
    const benchId = props.benchId ?? bench.principalId;
    const response = await this.harness.app.inject({
      method: 'POST',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/run-credentials`,
      headers: { authorization: bench.authorization },
      payload: { claimId: props.claimId },
    });
    return {
      statusCode: response.statusCode,
      cacheControl: response.headers['cache-control'],
      text: response.body,
      body: answerBodySchema.parse(response.json()),
    };
  }
}
