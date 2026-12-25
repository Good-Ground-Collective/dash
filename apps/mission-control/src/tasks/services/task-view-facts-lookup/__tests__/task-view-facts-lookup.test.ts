import { describe, expect, it } from 'vitest';

import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import { InMemoryTaskAgents } from '#src/tasks/__tests__/support/agents/in-memory-task-agents.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { LookedUpTaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import { CombinedTaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { deskBench } = taskIds;

describe('CombinedTaskViewFactsLookup', () => {
  it('counts only a queued agent task on a bench without agents as waiting for it', async () => {
    const services = new TaskServicesWorld();
    const agents = new InMemoryTaskAgents();
    const benches = new CapableBenches();
    const factsLookup = new CombinedTaskViewFactsLookup({
      agentNames: new LookedUpTaskAgentNames({ agents }),
      capabilities: benches,
      tokenWaits: services.world.claudeTokens.waits,
    });
    const own = await services.asked();
    const queued = {
      ...own,
      id: 'agent-task',
      agentId: agents.add({}),
    };
    const running = {
      ...queued,
      id: 'running-task',
      state: 'running' as const,
    };
    const read = () =>
      factsLookup.of({
        workspaceId: foundingWorkspaceId,
        tasks: [own, queued, running, null],
      });

    const without = await read();
    benches.allowAgents(deskBench);
    const withAgents = await read();

    expect([...without.waitingForBench]).toEqual(['agent-task']);
    expect([...withAgents.waitingForBench]).toEqual([]);
  });
});
