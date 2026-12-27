import { and, inArray, isNotNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';

import type { TaskSweepFailureProps } from '#src/tasks/contracts/task-operations.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

type TaskSet = PgUpdateSetSource<typeof taskTable>;

/** What a revocation adds to the writes that stop or sweep a task. */
export class RevocationWrites {
  /** The columns a request to cancel or stop sets, only when it comes of a revocation. A task no bench holds is not marked. */
  static asked(props: { revoked?: boolean; now: Date }): TaskSet {
    const columns: TaskSet = {};
    if (props.revoked) {
      const now = props.now.toISOString();
      columns.credentialsRevokedAt = sql`case when ${inArray(taskTable.state, heldTaskStates)} then coalesce(${taskTable.credentialsRevokedAt}, ${now}::timestamptz) end`;
      columns.failureReason = 'credentials_revoked';
    }
    return columns;
  }

  /** What cancelling a task no bench holds records of why: only a revocation is recorded. */
  static cancelled(props: { revoked?: boolean }): TaskSet {
    return {
      failureReason: props.revoked ? 'credentials_revoked' : null,
      failureMessage: null,
    };
  }

  /** How the sweep ends a task, and which task it must leave alone. */
  static swept(props: Pick<TaskSweepFailureProps, 'reason' | 'state'>) {
    const benchGone = props.reason === 'bench_removed';
    const marked = and(
      isNotNull(taskTable.credentialsRevokedAt),
      inArray(taskTable.state, heldTaskStates),
    );
    const applies = benchGone ? sql`false` : sql`(${marked})`;
    const state = sql`case when ${applies} and ${taskTable.cancelRequestedAt} is not null then 'cancelled' else ${props.state} end`;
    return {
      set: {
        state,
        failureReason: sql`case when not ${applies} then ${props.reason} when ${state} = 'cancelled' then coalesce(${taskTable.failureReason}, ${props.reason}) else 'credentials_revoked' end`,
      },
      fence: benchGone
        ? undefined
        : sql`not (${taskTable.kind} = 'chat' and ${marked})`,
    };
  }
}
