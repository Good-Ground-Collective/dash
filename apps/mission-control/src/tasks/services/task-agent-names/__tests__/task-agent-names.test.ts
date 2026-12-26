import { describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { LookedUpTaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('LookedUpTaskAgentNames', () => {
  it('names the agents of tasks of several workspaces, each from its own', async () => {
    const names = new LookedUpTaskAgentNames({
      agents: {
        forWorkspace: async () => null,
        namesFor: async ({ workspaceId, agentProfileIds }) =>
          new Map(agentProfileIds.map((id) => [id, `${id} of ${workspaceId}`])),
      },
    });
    const task = await new TaskServicesWorld().asked();

    const named = await names.of({
      tasks: [
        { ...task, agentId: 'robin' },
        { ...task, workspaceId: taskIds.otherWorkspace, agentId: 'wren' },
        { ...task, agentId: null },
        null,
      ],
    });

    expect(Object.fromEntries(named)).toEqual({
      robin: `robin of ${foundingWorkspaceId}`,
      wren: `wren of ${taskIds.otherWorkspace}`,
    });
  });
});
