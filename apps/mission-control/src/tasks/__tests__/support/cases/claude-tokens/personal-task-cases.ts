import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, deskBench, spareBench } = taskIds;

/** What only Postgres can show of personal work: a deleted agent's tasks, and claims that run side by side. */
export class PersonalTaskCases {
  static define(database: () => TasksDatabase): void {
    it('makes the queued task of a deleted agent personal work, on its starter’s own token', async () => {
      const profiles = new DrizzleAgentProfileRepository({
        database: database().database,
      });
      const agent = await profiles.create({
        workspaceId: foundingWorkspaceId,
        ownerUserId: ada,
        name: 'Researcher',
        persona: '',
        personaEnabled: true,
        plugins: [],
      });
      const task = await TaskQueueing.queue(database(), { agentId: agent.id });
      const claim = { benchId: deskBench, taskId: task.id };

      await database()
        .database.system.delete(agentProfileTable)
        .where(eq(agentProfileTable.id, agent.id));
      const waiting = await database().tasks.claim({
        workspaceId: foundingWorkspaceId,
        ...claim,
        now: TaskFixtures.after(1),
      });
      const own = await database().claudeTokens.hold();
      const claimed = await database().tasks.claim({
        workspaceId: foundingWorkspaceId,
        ...claim,
        now: TaskFixtures.after(2),
      });

      expect(waiting).toEqual({ kind: 'no_claude_token' });
      expect(claimed).toMatchObject({
        kind: 'claimed',
        task: { agentId: null, claudeTokenId: own },
      });
    });

    it('spreads claims made side by side on two benches over two tokens', async () => {
      const { claudeTokens, tasks } = database();
      const held = [await claudeTokens.hold(), await claudeTokens.hold()];
      const queued = await Promise.all(
        [deskBench, spareBench].map((benchId) =>
          TaskQueueing.queue(database(), { benchId }),
        ),
      );

      const results = await Promise.all(
        queued.map((task) =>
          tasks.claim({
            workspaceId: foundingWorkspaceId,
            benchId: task.benchId ?? deskBench,
            taskId: task.id,
            now: TaskFixtures.after(1),
          }),
        ),
      );

      const chosen = results.map((result) =>
        result.kind === 'claimed' ? result.task.claudeTokenId : result.kind,
      );
      expect(new Set(chosen)).toEqual(new Set(held));
    });
  }
}
