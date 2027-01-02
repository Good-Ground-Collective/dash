import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskLeaseLostError } from '#src/tasks/errors.ts';

type ClaimedTask = Pick<
  Task,
  'state' | 'claimId' | 'claimedAt' | 'leaseExpiresAt' | 'credentialsRevokedAt'
>;

/** Which claims may still be given a run's secrets. */
export class RunClaims {
  /**
   * The task, held under `claimId` with a lease that has not expired at `now`. Throws
   * `TaskLeaseLostError` otherwise, and `CredentialsRevokedError` for a held task whose
   * credentials were revoked.
   */
  static live<Held extends ClaimedTask>(props: {
    task: Held | undefined;
    taskId: string;
    claimId: string;
    now: Date;
  }): Held & { claimedAt: Date } {
    const { task, claimId, now } = props;
    if (
      task === undefined ||
      task.claimId !== claimId ||
      !heldTaskStates.some((state) => state === task.state) ||
      task.claimedAt === null ||
      task.leaseExpiresAt === null ||
      task.leaseExpiresAt <= now
    ) {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    if (task.credentialsRevokedAt !== null) {
      throw new CredentialsRevokedError();
    }
    return { ...task, claimedAt: task.claimedAt };
  }
}
