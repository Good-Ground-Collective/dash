import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { viewer } from '#src/agents/__tests__/support/needs-you-viewer.ts';
import {
  sessionId,
  everyFoundingSessionFilter,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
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

let scenario: WatchdogScenario;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
  scenario = new WatchdogScenario({
    principals: await ReporterOwners.of([reportedBy]),
  });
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

  it('publishes each session change to the workspace of that session', async () => {
    await scenario.hearInTwoWorkspaces(otherWorkspaceId);
    await scenario.sweepAfter(10);

    expect(scenario.sessionWorkspaces()).toEqual({
      [sessionId]: foundingWorkspaceId,
      there: otherWorkspaceId,
    });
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

    expect(await scenario.needsYouItems.listOpen(viewer)).toMatchObject([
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
    expect(await scenario.needsYouItems.listOpen(viewer)).toMatchObject([
      { kind: 'needs_input', agentId: 'plan-1' },
    ]);
    expect(scenario.published).toEqual([]);
  });
});

describe('PublishingAgentSessionWatchdog without a reporting account', () => {
  it('stores the stopped_responding item but publishes no needs-you event when the reporting service account is gone', async () => {
    const orphaned = new WatchdogScenario({
      principals: await ReporterOwners.of([]),
    });
    await orphaned.hear({ seq: 1 });

    await orphaned.sweepAfter(31);

    expect(await orphaned.liveness()).toEqual(['lost']);
    expect(await orphaned.needsYouItems.listOpen(viewer)).toMatchObject([
      { kind: 'stopped_responding', agentId: null, question: null },
    ]);
    expect(orphaned.sessionEvents()).toHaveLength(1);
    expect(orphaned.needsYouTypes()).toEqual([]);
  });
});

describe('PublishingAgentSessionWatchdog failures', () => {
  it('continues past a session whose Needs you change throws, rolls it back, and throws after publishing the rest', async () => {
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
    const failing = new WatchdogScenario({
      principals: await ReporterOwners.of([reportedBy]),
      needsYouItems: new FailingOpen(),
    });
    await failing.hearSessions(['broken', 'fine']);

    await expect(failing.sweepAfter(31)).rejects.toThrow(AggregateError);

    const states = await failing.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    expect(
      states.map(({ sessionId: id, liveness }) => ({ id, liveness })),
    ).toEqual([
      { id: 'broken', liveness: 'live' },
      { id: 'fine', liveness: 'lost' },
    ]);
    expect(failing.published.map((event) => event.type)).toEqual([
      'agent.session.updated',
      'needs-you.opened',
    ]);
  });

  it('publishes every committed session and aggregates announcement failures', async () => {
    const failure = new Error('owner lookup failed');
    const failing = new WatchdogScenario({
      principals: { find: vi.fn().mockRejectedValue(failure) },
    });
    await failing.hearSessions(['first', 'second']);

    await expect(failing.sweepAfter(31)).rejects.toMatchObject({
      errors: [failure, failure],
    });

    expect(failing.published.map((event) => event.type)).toEqual([
      'agent.session.updated',
      'agent.session.updated',
    ]);
    expect(await failing.liveness()).toEqual(['lost', 'lost']);
    expect(await failing.needsYouItems.listOpen(viewer)).toMatchObject([
      { kind: 'stopped_responding' },
      { kind: 'stopped_responding' },
    ]);

    expect(await failing.sweepAfter(32)).toBe(0);
    expect(failing.published).toHaveLength(2);
  });
});

describe('PublishingAgentSessionWatchdog Needs you kinds', () => {
  it('raises no Needs you item for a subagent marked lost, or a parent marked only stale', async () => {
    await scenario.hear({ seq: 1 });
    await scenario.sweepAfter(11);
    expect(await scenario.liveness()).toEqual(['stale']);

    const subagents = new WatchdogScenario({
      principals: await ReporterOwners.of([reportedBy]),
    });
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
    const before = await scenario.livenessChangedAt();
    vi.setSystemTime(new Date(heardAt.getTime() + 5 * 60_000));
    await scenario.hear({ seq: 2 });
    const stillLive = await scenario.livenessChangedAt();
    await scenario.sweepAfter(16);
    const stale = await scenario.livenessChangedAt();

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

  it.each(['question', 'blocked', 'complete'] as const)(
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

describe('PublishingAgentSessionWatchdog waiting sessions', () => {
  it('marks a waiting session stale at 30 minutes and lost at 2 hours, publishing each change once', async () => {
    await scenario.hear({ seq: 1, status: 'waiting' });

    await scenario.sweepAfter(29);
    expect(await scenario.liveness()).toEqual(['live']);
    await scenario.sweepAfter(30);
    expect(await scenario.liveness()).toEqual(['stale']);
    await scenario.sweepAfter(120);

    expect(await scenario.liveness()).toEqual(['lost']);
    expect(scenario.sessionEvents()).toMatchObject([
      { data: { status: 'waiting', liveness: 'stale' } },
      { data: { status: 'waiting', liveness: 'lost' } },
    ]);
  });

  it('opens one stopped_responding item when a waiting session is lost, and its next heartbeat makes it live again', async () => {
    await scenario.hear({ seq: 1, status: 'waiting' });
    await scenario.sweepAfter(121);
    expect(await scenario.needsYouItems.listOpen(viewer)).toMatchObject([
      { kind: 'stopped_responding', agentId: null },
    ]);
    vi.setSystemTime(new Date(heardAt.getTime() + 123 * 60_000));
    await scenario.hear({ seq: 2, status: 'waiting' });

    expect(await scenario.liveness()).toEqual(['live']);
  });

  it('leaves a waiting parent live while a subagent is still reporting', async () => {
    await scenario.hear({ seq: 1, status: 'waiting' });
    await scenario.hear({ seq: 2, agentId: 'plan-1' });
    vi.setSystemTime(new Date(heardAt.getTime() + 25 * 60_000));
    await scenario.hear({ seq: 3, agentId: 'plan-1' });

    await scenario.sweepAfter(35);

    expect(await scenario.liveness()).toEqual(['live', 'stale']);
  });
});
