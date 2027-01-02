import { describe, expect, it } from 'vitest';

import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import { InMemoryTaskAgents } from '#src/tasks/__tests__/support/agents/in-memory-task-agents.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { LookedUpTaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import { CombinedTaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';

const { deskBench } = taskIds;

/** A lookup over benches that report nothing until a test lets them, with a queued task with no agent and one with an agent. */
class LookupWorld {
  static async start() {
    const services = new TaskServicesWorld();
    const agents = new InMemoryTaskAgents();
    const benches = new CapableBenches();
    const factsLookup = new CombinedTaskViewFactsLookup({
      agentNames: new LookedUpTaskAgentNames({ agents }),
      capabilities: benches,
      tokenWaits: services.world.claudeTokens.waits,
    });
    const personal = { ...(await services.asked()), id: 'personal-task' };
    const agent = { ...personal, id: 'agent-task', agentId: agents.add({}) };
    const waiting = async (tasks: readonly (typeof personal | null)[]) => [
      ...(await factsLookup.of({ tasks })).waitingForBench,
    ];
    const takesChatSettings = (
      task: Omit<typeof personal, 'benchId'> & { benchId: string | null },
    ) => factsLookup.takesChatSettings({ task });
    return { benches, personal, agent, waiting, takesChatSettings };
  }
}

describe('CombinedTaskViewFactsLookup', () => {
  it.each([
    {
      reports: 'nothing',
      personalWork: false,
      agentWork: false,
      expected: ['personal-task', 'agent-task'],
    },
    {
      reports: 'only personal work',
      personalWork: true,
      agentWork: false,
      expected: ['agent-task'],
    },
    {
      reports: 'only agents',
      personalWork: false,
      agentWork: true,
      expected: ['personal-task'],
    },
    {
      reports: 'personal work and agents',
      personalWork: true,
      agentWork: true,
      expected: [],
    },
  ])(
    'on a bench that reports $reports, counts the queued tasks it cannot run as waiting for it',
    async ({ personalWork, agentWork, expected }) => {
      const { benches, personal, agent, waiting } = await LookupWorld.start();
      if (personalWork) benches.allowPersonal(deskBench);
      if (agentWork) benches.allowAgents(deskBench);

      const waitingIds = await waiting([personal, agent, null]);

      expect(waitingIds).toEqual(expected);
    },
  );

  it('counts a queued chat as waiting for a bench that does not run chats, with an agent or without', async () => {
    const { benches, personal, agent, waiting } = await LookupWorld.start();
    const chats = [personal, agent].map((task) => ({
      ...task,
      kind: 'chat' as const,
    }));
    benches.allowPersonal(deskBench);
    benches.allowAgents(deskBench);

    const withoutChat = await waiting(chats);
    benches.allowChat(deskBench);
    const withChat = await waiting(chats);

    expect(withoutChat).toEqual(['personal-task', 'agent-task']);
    expect(withChat).toEqual([]);
  });

  it('does not count a running task as waiting for its bench, with an agent or without', async () => {
    const { personal, agent, waiting } = await LookupWorld.start();

    const waitingIds = await waiting([
      { ...personal, state: 'running' as const },
      { ...agent, state: 'running' as const },
    ]);

    expect(waitingIds).toEqual([]);
  });
});

describe('CombinedTaskViewFactsLookup and a mission on the host', () => {
  it('counts it as waiting until its bench reports it is a Mac', async () => {
    const { benches, personal, waiting } = await LookupWorld.start();
    const mission = {
      ...personal,
      kind: 'chat' as const,
      mission: {
        ...MissionFixtures.ASKED,
        settings: {
          ...MissionFixtures.ASKED.settings,
          sandbox: 'host' as const,
        },
      },
    };
    benches.allowPersonal(deskBench);
    benches.allowChat(deskBench);

    benches.reportOs(deskBench, 'linux');
    const onLinux = await waiting([mission]);
    benches.reportOs(deskBench, 'darwin');
    const onMac = await waiting([mission]);

    expect(onLinux).toEqual(['personal-task']);
    expect(onMac).toEqual([]);
  });
});

describe('CombinedTaskViewFactsLookup and chat settings', () => {
  it('says a task takes none once its bench was removed', async () => {
    const { benches, personal, takesChatSettings } = await LookupWorld.start();
    benches.allowChatSettings(deskBench);

    const onBench = await takesChatSettings(personal);
    const removed = await takesChatSettings({ ...personal, benchId: null });

    expect(onBench).toBe(true);
    expect(removed).toBe(false);
  });
});
