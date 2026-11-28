import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import {
  WatchdogScenario,
  heardAt,
  reportedBy,
} from '#src/agents/__tests__/support/watchdog-scenario.ts';
import { CallerCheckedAgentHeartbeats } from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

let scenario: WatchdogScenario;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
  scenario = new WatchdogScenario({
    principals: await ReporterOwners.of([reportedBy]),
  });
});
afterEach(() => vi.useRealTimers());

describe('Needs you owner lookup', () => {
  it('looks up the owner only after a heartbeat changes an item', async () => {
    const owners = await ReporterOwners.of([reportedBy]);
    const find = vi.fn((props: { id: string }) => owners.find(props));
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    const triage = new RulesNeedsYouTriage({
      repository: new InMemoryNeedsYouItems(),
      liveEvents,
      principals: { find },
    });
    await scenario.hear({ seq: 1 });
    const [working] = await scenario.records.listUpdatedSince({
      since: new Date(0),
    });
    if (working === undefined) throw new Error('Missing session');
    const unchanged = await triage.triage({
      state: working,
      transaction: null,
    });
    expect(find).not.toHaveBeenCalled();
    await triage.announce(unchanged);
    expect(find).not.toHaveBeenCalled();

    await scenario.hear({
      seq: 2,
      status: 'question',
      question: { text: 'Which?' },
    });
    const [question] = await scenario.records.listUpdatedSince({
      since: new Date(0),
    });
    if (question === undefined) throw new Error('Missing session');
    const changed = await triage.triage({ state: question, transaction: null });
    expect(find).not.toHaveBeenCalled();
    await triage.announce(changed);
    expect(find).toHaveBeenCalledExactlyOnceWith({ id: reportedBy });
    expect(published).toMatchObject([
      { audience: { kind: 'person', userId: reporterOwnerId } },
    ]);
  });
});

describe('Watchdog announcement failures', () => {
  it('publishes every committed session and aggregates announcement failures', async () => {
    const records = new InMemoryAgentRecords();
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    const failure = new Error('owner lookup failed');
    const watchdog = new PublishingAgentSessionWatchdog({
      repository: records,
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: new InMemoryNeedsYouItems(),
        liveEvents,
        principals: {
          find: vi.fn().mockRejectedValue(failure),
        },
      }),
    });
    for (const [seq, id] of ['first', 'second'].entries()) {
      await records.record({
        reporterName: 'seth-laptop',
        benchId: 'studio-mac',
        reportedBy,
        message: AgentHeartbeatFixtures.message({ seq, sessionId: id }),
      });
    }

    await expect(
      watchdog.sweep({ now: new Date(heardAt.getTime() + 31 * 60_000) }),
    ).rejects.toMatchObject({
      errors: [failure, failure],
    });
    expect(published.map((event) => event.type)).toEqual([
      'agent.session.updated',
      'agent.session.updated',
    ]);
  });
});

describe('Heartbeat announcement failures', () => {
  it('reports a committed heartbeat successfully when its owner lookup fails', async () => {
    const failure = new Error('owner lookup failed');
    const records = new InMemoryAgentRecords();
    const liveEvents = new InProcessLiveEvents();
    const triage = new RulesNeedsYouTriage({
      repository: new InMemoryNeedsYouItems(),
      liveEvents,
      principals: { find: vi.fn().mockRejectedValue(failure) },
    });
    const heartbeats = new CallerCheckedAgentHeartbeats({
      repository: records,
      liveEvents,
      triage,
    });
    const caller = {
      principalId: reportedBy,
      keyId: 'key',
      scopes: ['heartbeat:write'] as const,
      account: { kind: 'bench' as const, benchId: 'studio-mac' },
    };
    const message = AgentHeartbeatFixtures.message({
      status: 'question',
      question: { text: 'Which?' },
    });

    const result = await heartbeats.report({
      caller: { ...caller, scopes: [...caller.scopes] },
      reporterName: 'seth-laptop',
      message,
    });

    expect(result.outcome).toBe('created');
    expect(records.heartbeats).toHaveLength(1);
  });
});
