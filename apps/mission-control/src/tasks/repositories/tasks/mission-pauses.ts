import { type SQL, sql } from 'drizzle-orm';

import type { TaskUpdateProps } from '#src/tasks/contracts/task-operations.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** How a mission's pause carries over when the mission changes hands between benches. */
export class MissionPauses {
  /** A paused mission taken up again is told to pause, since its new run has not heard. */
  static toTell(): SQL {
    return sql`coalesce(${taskTable.pauseRequestedAt}, case when ${taskTable.resumeRequestedAt} is null then ${taskTable.pausedAt} end)`;
  }

  /** The pause as a bench's report leaves it, on the locked row the report changes. */
  static afterReport(
    current: Pick<
      typeof taskTable.$inferSelect,
      'pausedAt' | 'pauseRequestedAt'
    >,
    report: Pick<TaskUpdateProps, 'state' | 'now'>,
  ) {
    const unheard =
      report.state === 'resumable' && current.pauseRequestedAt !== null;
    return {
      pausedAt: unheard ? (current.pausedAt ?? report.now) : current.pausedAt,
      pauseRequestedAt: unheard ? null : current.pauseRequestedAt,
    };
  }

  /** A pause the releasing bench never heard takes effect as the mission leaves it. */
  static settledOnRelease(now: Date) {
    const at = sql`${now.toISOString()}::timestamptz`;
    return {
      pausedAt: sql`coalesce(${taskTable.pausedAt}, case when ${taskTable.pauseRequestedAt} is not null then ${at} end)`,
      pauseRequestedAt: null,
    };
  }
}
