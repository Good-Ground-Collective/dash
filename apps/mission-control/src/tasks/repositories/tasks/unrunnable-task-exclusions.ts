import { isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { macOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The queued work a bench is not given: what its daemon cannot run, work of another workspace, and others' work when the bench is Personal. */
export class UnrunnableTaskExclusions {
  /**
   * Leaves out what the bench's daemon cannot run: chats when `chat` is `false`, agent tasks when
   * `agents` is `false` and tasks with no agent when `personal` is `false`. Whatever the daemon
   * can run, it leaves out a task whose workspace is not its bench's, and other people's tasks,
   * with or without an agent, on a bench its pairer marked Personal.
   *
   * A mission that runs on the host is left out unless `os` is a Mac's, so an omitted or unknown
   * `os` leaves it out too. A stored `sandbox` that is neither `container` nor `host` is left out
   * for every bench, and a missing one is `container`.
   */
  static of(capabilities: {
    chat?: boolean;
    agents?: boolean;
    personal?: boolean;
    os?: string | null;
  }): (SQL | undefined)[] {
    return [
      UnrunnableTaskExclusions.onBenchThatTakesIt(),
      UnrunnableTaskExclusions.inSandboxOf(capabilities.os),
      capabilities.chat === false ? ne(taskTable.kind, 'chat') : undefined,
      capabilities.agents === false
        ? isNull(taskTable.agentProfileId)
        : undefined,
      capabilities.personal === false
        ? isNotNull(taskTable.agentProfileId)
        : undefined,
    ];
  }

  /** Compares as jsonb, so a JSON `null` or a number is not mistaken for a missing key. */
  private static inSandboxOf(os: string | null | undefined): SQL {
    const sandbox = sql`coalesce(${taskTable.missionSettings} -> 'sandbox', '"container"'::jsonb)`;
    return os === macOperatingSystem
      ? sql`${sandbox} in ('"container"'::jsonb, '"host"'::jsonb)`
      : sql`${sandbox} = '"container"'::jsonb`;
  }

  private static onBenchThatTakesIt(): SQL {
    return sql`exists (select 1 from ${serviceProfileTable} where ${serviceProfileTable.principalId} = ${taskTable.serviceProfileId} and ${serviceProfileTable.workspaceId} = ${taskTable.workspaceId} and (not ${serviceProfileTable.personal} or ${serviceProfileTable.ownerUserId} = ${taskTable.ownerUserId}))`;
  }
}
