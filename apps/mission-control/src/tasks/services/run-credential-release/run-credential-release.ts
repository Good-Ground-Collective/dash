import { z } from 'zod';

import type {
  AgentRunCredential,
  AgentRunCredentialIssuer,
} from '#src/agent-profiles/services/agent-run-credential-issuer/agent-run-credential-issuer.ts';
import { TaskLeaseLostError, TaskNotFoundError } from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const fencedRunCredentialReleasePropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'held'>>(),
  issuer: z.custom<AgentRunCredentialIssuer>(),
});

export interface RunCredentialRelease {
  /**
   * The credentials of the task's run, for the bench that holds it under `claimId` with an
   * unexpired lease. Rejects with `TaskLeaseLostError` for any other caller, and with
   * `TaskNotFoundError` for a task with no agent. The agent-side refusals, including a missing
   * profile and agent identities being turned off, are those of `AgentRunCredentialIssuer.issue`.
   */
  issue(props: {
    benchId: string;
    workspaceId: string;
    taskId: string;
    claimId: string;
  }): Promise<AgentRunCredential>;
}

/** Releases an agent's secrets only to the bench whose claim on the task is still live. */
export class FencedRunCredentialRelease implements RunCredentialRelease {
  private readonly tasks: Pick<TaskRepository, 'held'>;
  private readonly issuer: AgentRunCredentialIssuer;

  constructor(props: z.input<typeof fencedRunCredentialReleasePropsSchema>) {
    const parsed = fencedRunCredentialReleasePropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.issuer = parsed.issuer;
  }

  async issue(props: {
    benchId: string;
    workspaceId: string;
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

    return this.issuer.issue({
      workspaceId: props.workspaceId,
      agentProfileId: task.agentId,
      starterUserId: task.ownerUserId,
      claudeTokenId: task.claudeTokenId,
      claimedAt: task.claimedAt,
    });
  }
}
