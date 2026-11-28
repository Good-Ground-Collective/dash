import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AgentHeartbeatFixtures,
  sessionId,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const heardAt = new Date('2026-11-27T10:00:00Z');
const reportedBy = '00000000-0000-4000-8000-0000000000b1';

/** A watchdog over in-memory records on a fixed clock that starts at `heardAt`. */
class WatchdogScenario {
  readonly records = new InMemoryAgentRecords();
  readonly needsYouItems = new InMemoryNeedsYouItems();
  readonly published: LiveEvent[] = [];
  readonly watchdog: PublishingAgentSessionWatchdog;

  constructor(principals: Awaited<ReturnType<typeof ReporterOwners.of>>) {
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => this.published.push(event));
    this.watchdog = new PublishingAgentSessionWatchdog({
      repository: this.records,
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: this.needsYouItems,
        liveEvents,
        principals,
      }),
    });
  }

  /** The `agent.session.updated` events published so far. */
  sessionEvents(): LiveEvent[] {
    return this.published.filter(
      (event) => event.type === 'agent.session.updated',
    );
  }

  /** The `needs-you.*` event types published so far. */
  needsYouTypes(): string[] {
    return this.published
      .map((event) => event.type)
      .filter((type) => type.startsWith('needs-you.'));
  }

  async hear(
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
  ): Promise<void> {
    await this.records.record({
      reporterName: 'seth-laptop',
      benchId: 'studio-mac',
      reportedBy,
      message: AgentHeartbeatFixtures.message(payload),
    });
  }

  async sweepAfter(minutes: number): Promise<number> {
    return this.watchdog.sweep({
      now: new Date(heardAt.getTime() + minutes * 60_000),
    });
  }

  async liveness(): Promise<string[]> {
    const states = await this.records.listUpdatedSince({ since: new Date(0) });
    return states.map((state) => state.liveness);
  }
}

let scenario: WatchdogScenario;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
  scenario = new WatchdogScenario(await ReporterOwners.of([reportedBy]));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('PublishingAgentSessionWatchdog', () => {
  it('leaves a working session alone after 9 minutes of silence', async () => {
    await scenario.hear({ seq: 1 });

    const changed = await scenario.sweepAfter(9);

    expect(changed).toBe(0);
    expect(await scenario.liveness()).toEqual(['live']);
    expect(scenario.published).toEqual([]);
  });

  it('marks a working session stale at 10 minutes and lost at 30, publishing each change once', async () => {
    await scenario.hear({ seq: 1 });

    await scenario.sweepAfter(10);
    await scenario.sweepAfter(11);
    expect(await scenario.liveness()).toEqual(['stale']);

    await scenario.sweepAfter(29);
    expect(await scenario.liveness()).toEqual(['stale']);
    await scenario.sweepAfter(30);
    await scenario.sweepAfter(31);

    expect(await scenario.liveness()).toEqual(['lost']);
    expect(scenario.sessionEvents()).toMatchObject([
      { type: 'agent.session.updated', data: { liveness: 'stale' } },
      { type: 'agent.session.updated', data: { liveness: 'lost' } },
    ]);
  });

  it('publishes each session change to the whole workspace', async () => {
    await scenario.hear({ seq: 1 });

    await scenario.sweepAfter(10);

    expect(scenario.sessionEvents()).toMatchObject([
      { audience: { kind: 'workspace' } },
    ]);
  });

  it('marks a session lost at once when the first sweep comes after 30 minutes', async () => {
    await scenario.hear({ seq: 1 });

    await scenario.sweepAfter(45);

    expect(await scenario.liveness()).toEqual(['lost']);
  });

  it('marks a silent subagent as well as its session', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.hear({ seq: 2, agentId: 'plan-1' });

    const changed = await scenario.sweepAfter(10);

    expect(changed).toBe(2);
    expect(await scenario.liveness()).toEqual(['stale', 'stale']);
  });
});

describe('PublishingAgentSessionWatchdog parent liveness', () => {
  it('leaves a parent alone while one of its subagents is still reporting, and marks the subagent on its own silence', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.hear({ seq: 2, agentId: 'plan-1' });
    await scenario.hear({ seq: 3, agentId: 'plan-2' });
    vi.setSystemTime(new Date(heardAt.getTime() + 8 * 60_000));
    await scenario.hear({ seq: 4, agentId: 'plan-2' });

    const changed = await scenario.sweepAfter(12);

    expect(changed).toBe(1);
    expect(await scenario.liveness()).toEqual(['live', 'stale', 'live']);
    expect(scenario.sessionEvents()).toMatchObject([
      { data: { agentId: 'plan-1', liveness: 'stale' } },
    ]);
  });

  it('marks the parent once its last subagent has gone silent too', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.hear({ seq: 2, agentId: 'plan-1' });

    await scenario.sweepAfter(31);

    expect(await scenario.liveness()).toEqual(['lost', 'lost']);
  });
});

describe('PublishingAgentSessionWatchdog Needs you', () => {
  it('resolves every open Needs you item of a session whose own row goes lost, and opens one stopped_responding item', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.hear({ seq: 2, agentId: 'plan-1' });
    await scenario.hear({ seq: 3, agentId: 'plan-2' });
    await scenario.needsYouItems.open({
      reportedBy,
      sessionId,
      agentId: 'plan-1',
      question: { text: 'Which?' },
      kind: 'needs_input',
    });

    await scenario.sweepAfter(31);
    await scenario.sweepAfter(32);

    expect(await scenario.needsYouItems.listOpen()).toMatchObject([
      { kind: 'stopped_responding', agentId: null, question: null },
    ]);
    expect(scenario.needsYouTypes()).toEqual([
      'needs-you.resolved',
      'needs-you.opened',
    ]);
    expect(
      scenario.published
        .filter((event) => event.type.startsWith('needs-you.'))
        .map((event) => event.audience),
    ).toEqual([
      { kind: 'person', userId: reporterOwnerId },
      { kind: 'person', userId: reporterOwnerId },
    ]);
  });

  it('leaves a silent parent live while a subagent waits on a question, keeping the question open', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.hear({
      seq: 2,
      agentId: 'plan-1',
      status: 'question',
      question: { text: 'Which?' },
    });
    await scenario.needsYouItems.open({
      reportedBy,
      sessionId,
      agentId: 'plan-1',
      question: { text: 'Which?' },
      kind: 'needs_input',
    });

    const changed = await scenario.sweepAfter(45);

    expect(changed).toBe(0);
    expect(await scenario.liveness()).toEqual(['live', 'live']);
    expect(await scenario.needsYouItems.listOpen()).toMatchObject([
      { kind: 'needs_input', agentId: 'plan-1' },
    ]);
    expect(scenario.published).toEqual([]);
  });
});

describe('PublishingAgentSessionWatchdog failures', () => {
  it('continues past a session whose Needs you change throws, rolls it back, and throws after publishing the rest', async () => {
    const records = new InMemoryAgentRecords();
    class FailingOpen extends InMemoryNeedsYouItems {
      override async open(
        props: Parameters<InMemoryNeedsYouItems['open']>[0],
      ): ReturnType<InMemoryNeedsYouItems['open']> {
        if (props.sessionId === 'broken') {
          throw new Error('open failed');
        }
        return super.open(props);
      }
    }
    const needsYouItems = new FailingOpen();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));
    const watchdog = new PublishingAgentSessionWatchdog({
      repository: records,
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: needsYouItems,
        liveEvents,
        principals: await ReporterOwners.of([reportedBy]),
      }),
    });
    for (const [seq, id] of ['broken', 'fine'].entries()) {
      await records.record({
        reporterName: 'seth-laptop',
        benchId: 'studio-mac',
        reportedBy,
        message: AgentHeartbeatFixtures.message({ seq, sessionId: id }),
      });
    }

    await expect(
      watchdog.sweep({ now: new Date(heardAt.getTime() + 31 * 60_000) }),
    ).rejects.toThrow(AggregateError);

    const states = await records.listUpdatedSince({ since: new Date(0) });
    expect(
      states.map(({ sessionId: id, liveness }) => ({ id, liveness })),
    ).toEqual([
      { id: 'broken', liveness: 'live' },
      { id: 'fine', liveness: 'lost' },
    ]);
    expect(published.map((event) => event.type)).toEqual([
      'agent.session.updated',
      'needs-you.opened',
    ]);
  });
});

describe('PublishingAgentSessionWatchdog Needs you kinds', () => {
  it('raises no Needs you item for a subagent marked lost, or a parent marked only stale', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.sweepAfter(11);
    expect(await scenario.liveness()).toEqual(['stale']);

    const subagents = new WatchdogScenario(
      await ReporterOwners.of([reportedBy]),
    );
    await subagents.hear({ seq: 1, agentId: 'plan-1' });
    await subagents.sweepAfter(31);
    expect(await subagents.liveness()).toEqual(['lost']);

    expect(scenario.needsYouTypes()).toEqual([]);
    expect(subagents.needsYouTypes()).toEqual([]);
  });
});

describe('PublishingAgentSessionWatchdog liveness change', () => {
  it('sets livenessChangedAt when it marks a row, and leaves it while the row stays live', async () => {
    await scenario.hear({ seq: 1 });
    const before = (
      await scenario.records.listUpdatedSince({ since: new Date(0) })
    )[0]?.livenessChangedAt;
    vi.setSystemTime(new Date(heardAt.getTime() + 5 * 60_000));
    await scenario.hear({ seq: 2 });
    const stillLive = (
      await scenario.records.listUpdatedSince({ since: new Date(0) })
    )[0]?.livenessChangedAt;
    await scenario.sweepAfter(16);
    const stale = (
      await scenario.records.listUpdatedSince({ since: new Date(0) })
    )[0]?.livenessChangedAt;

    expect(stillLive).toBe(before);
    expect(stale).not.toBe(before);
  });
});

describe('PublishingAgentSessionWatchdog recovery', () => {
  it('clears stale and lost with the next heartbeat', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.sweepAfter(35);
    expect(await scenario.liveness()).toEqual(['lost']);

    vi.setSystemTime(new Date(heardAt.getTime() + 36 * 60_000));
    await scenario.hear({ seq: 2 });

    expect(await scenario.liveness()).toEqual(['live']);
    await scenario.sweepAfter(36);
    expect(await scenario.liveness()).toEqual(['live']);
  });

  it.each(['question', 'waiting', 'blocked', 'complete'] as const)(
    'never marks a session whose status is %s',
    async (status) => {
      await scenario.hear({ seq: 1, status });

      const changed = await scenario.sweepAfter(120);

      expect(changed).toBe(0);
      expect(await scenario.liveness()).toEqual(['live']);
      expect(scenario.published).toEqual([]);
    },
  );
});
