import { z } from 'zod';

import type {
  AgentRunCredential,
  AgentRunCredentials,
} from '#src/agent-profiles/services/agent-run-credentials/agent-run-credentials.ts';
import { TaskLeaseLostError, TaskNotFoundError } from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const fencedRunCredentialsPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'held'>>(),
  agents: z.custom<AgentRunCredentials>(),
});

export interface RunCredentials {
  /**
   * The credentials of the task's run, for the bench that holds it under `claimId` with an
   * unexpired lease. Rejects with `TaskLeaseLostError` for any other caller, and with
   * `TaskNotFoundError` for a task with no agent.
   */
  issue(props: {
    benchId: string;
    taskId: string;
    claimId: string;
  }): Promise<AgentRunCredential>;
}

/** Releases an agent's secrets only to the bench whose claim on the task is still live. */
export class FencedRunCredentials implements RunCredentials {
  private readonly tasks: Pick<TaskRepository, 'held'>;
  private readonly agents: AgentRunCredentials;

  constructor(props: z.input<typeof fencedRunCredentialsPropsSchema>) {
    const parsed = fencedRunCredentialsPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.agents = parsed.agents;
  }

  async issue(props: {
    benchId: string;
    taskId: string;
    claimId: string;
  }): Promise<AgentRunCredential> {
    const held = await this.tasks.held(props.benchId);
    const task = held.find(
      (candidate) =>
        candidate.id === props.taskId && candidate.claimId === props.claimId,
    );
    if (
      task === undefined ||
      task.claimedAt === null ||
      task.leaseExpiresAt === null ||
      task.leaseExpiresAt <= new Date()
    ) {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    if (task.agentId === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }

    return this.agents.issue({
      ownerUserId: task.ownerUserId,
      agentProfileId: task.agentId,
      claudeTokenId: task.claudeTokenId,
      claimedAt: task.claimedAt,
    });
  }
}
