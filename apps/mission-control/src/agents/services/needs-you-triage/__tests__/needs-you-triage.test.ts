import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
});
afterEach(() => vi.useRealTimers());

describe('Needs you owner lookup', () => {
  it('looks up the owner only after a heartbeat changes an item', async () => {
    const owners = await ReporterOwners.of([reportedBy]);
    const scenario = new WatchdogScenario({ principals: owners });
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
