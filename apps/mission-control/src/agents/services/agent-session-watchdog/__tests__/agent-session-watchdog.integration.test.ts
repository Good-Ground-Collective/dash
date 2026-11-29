import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  heardAt,
  reportedBy,
} from '#src/agents/__tests__/support/watchdog-scenario.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
});
afterEach(() => vi.useRealTimers());

describe('PublishingAgentSessionWatchdog announcement failures', () => {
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
