import type {
  TaskResult,
  TaskUpdate,
} from '@good-ground-collective/agentic-communication-standards';

import type { ReportedRateLimit } from '#src/agent-profiles/contracts/claude-rate-limit-reading.ts';
import type {
  BenchPlace,
  TaskFinishProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';

type BenchUpdate = Omit<TaskUpdateProps, 'now'> & {
  benchId: string;
  rateLimit?: ReportedRateLimit;
};
type BenchFinish = Omit<TaskFinishProps, 'now'>;

/** What the bench's `task.update` and `task.result` messages mean for the queue. */
export class BenchTaskMessages {
  /** `waiting-on-you` waits. `resumable` releases a chat, so the bench must store its last lines and acknowledge its messages before reporting it: once the claim is released, both are refused with `TASK_LEASE_LOST`. `starting`, `running` and any newer state keep the task running while they renew its lease. */
  static update(props: BenchPlace & { message: TaskUpdate }): BenchUpdate {
    const { payload } = props.message;
    const update: BenchUpdate = {
      benchId: props.benchId,
      workspaceId: props.workspaceId,
      taskId: payload.taskId,
      claimId: payload.claimId,
      state: BenchTaskMessages.stateOf(payload.state),
    };
    if (payload.sessionId !== undefined) {
      update.sessionId = payload.sessionId;
    }
    if (payload.questionId !== undefined) {
      update.questionId = payload.questionId;
    }
    if (payload.seq !== undefined) {
      update.seq = payload.seq;
    }
    if (payload.rateLimit !== undefined) {
      update.rateLimit = payload.rateLimit;
    }
    return update;
  }

  /** The failure is kept only with `failed`, and the artifact only when both its id and version came. */
  static finish(props: BenchPlace & { message: TaskResult }): BenchFinish {
    const { payload } = props.message;
    const finish: BenchFinish = {
      benchId: props.benchId,
      workspaceId: props.workspaceId,
      taskId: payload.taskId,
      claimId: payload.claimId,
      outcome: payload.outcome,
    };
    if (payload.sessionId !== undefined) {
      finish.sessionId = payload.sessionId;
    }

    if (payload.outcome === 'failed' && payload.failure !== undefined) {
      finish.failure = payload.failure;
    }

    if (
      payload.artifactId !== undefined &&
      payload.artifactVersion !== undefined
    ) {
      finish.artifact = {
        id: payload.artifactId,
        version: payload.artifactVersion,
      };
    }

    if (payload.answer !== undefined) {
      finish.answer = payload.answer;
    }
    if (payload.costUsd !== undefined) {
      finish.costUsd = payload.costUsd;
    }
    if (payload.numTurns !== undefined) {
      finish.numTurns = payload.numTurns;
    }

    return finish;
  }

  private static stateOf(reported: string): BenchUpdate['state'] {
    if (reported === 'waiting-on-you') {
      return 'waiting_on_you';
    }
    return reported === 'resumable' ? 'resumable' : 'running';
  }
}
