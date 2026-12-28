import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What Postgres holds of a task that runs as an agent. */
export class AgentTaskCases {
  static define(database: () => TasksDatabase): void {
    it('leaves agent tasks out for a bench without agents, and keeps a task whose agent is deleted', async () => {
      const profiles = new DrizzleAgentProfileRepository({
        database: database().database,
      });
      const agent = await profiles.create({
        workspaceId: foundingWorkspaceId,
        ownerUserId: taskIds.ada,
        name: 'Researcher',
        persona: '',
        personaEnabled: true,
        plugins: [],
      });
      const task = await TaskQueueing.queue(database(), { agentId: agent.id });
      const claim = { benchId: taskIds.deskBench, taskId: task.id };

      await expect(
        database().tasks.offers(
          { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
          2,
          { agents: false },
        ),
      ).resolves.toEqual([]);
      await expect(
        database().tasks.claim({
          workspaceId: foundingWorkspaceId,
          ...claim,
          now: new Date(),
          agents: false,
        }),
      ).resolves.toEqual({ kind: 'unavailable' });
      await expect(
        database().tasks.offers(
          { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
          2,
          { agents: true },
        ),
      ).resolves.toEqual([task]);

      await database()
        .database.system.delete(agentProfileTable)
        .where(eq(agentProfileTable.id, agent.id));
      await expect(
        database().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).resolves.toMatchObject({ agentId: null });
    });
  }
}
