import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionId } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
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

class ReasonRig {
  readonly scenario: WatchdogScenario;
  readonly triage: RulesNeedsYouTriage;

  private constructor(props: {
    scenario: WatchdogScenario;
    triage: RulesNeedsYouTriage;
  }) {
    this.scenario = props.scenario;
    this.triage = props.triage;
  }

  async hear(
    payload: NonNullable<Parameters<WatchdogScenario['hear']>[0]>,
  ): Promise<void> {
    await this.scenario.hear(payload);
    const states = await this.scenario.records.listUpdatedSince({
      since: new Date(0),
    });
    const state = states.find(
      ({ agentId }) => agentId === (payload.agentId ?? null),
    );
    if (state === undefined) throw new Error('Missing session');
    await this.triage.triage({ state, transaction: null });
  }

  reasons(): string[] {
    return [...this.scenario.needsYouItems.resolvedReasons.values()];
  }

  static async open(): Promise<ReasonRig> {
    const owners = await ReporterOwners.of([reportedBy]);
    const scenario = new WatchdogScenario({ principals: owners });
    return new ReasonRig({
      scenario,
      triage: new RulesNeedsYouTriage({
        repository: scenario.needsYouItems,
        liveEvents: new InProcessLiveEvents(),
        principals: owners,
      }),
    });
  }
}

describe('Needs you triage resolved reasons', () => {
  it('says answered when the agent leaves needs-input', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({
      seq: 1,
      status: 'question',
      question: { text: 'Which?' },
    });

    await rig.hear({ seq: 2, status: 'working' });

    expect(rig.reasons()).toEqual(['answered']);
  });

  it('says session ended when the session finishes with a question waiting', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({
      seq: 1,
      status: 'question',
      question: { text: 'Which?' },
    });

    await rig.hear({ seq: 2, status: 'complete' });

    expect(rig.reasons()).toEqual(['session_ended']);
  });

  it('says session ended for a subagent’s question when its session finishes', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({ seq: 1 });
    await rig.hear({
      seq: 2,
      agentId: 'plan-1',
      status: 'question',
      question: { text: 'Which?' },
    });

    await rig.hear({ seq: 3, status: 'complete' });

    expect(rig.reasons()).toEqual(['session_ended']);
  });

  it('says session lost when the watchdog marks the session lost, and resumed when it responds again', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({ seq: 1 });
    await rig.scenario.needsYouItems.open({
      reportedBy,
      sessionId,
      agentId: null,
      question: { text: 'Which?' },
      kind: 'needs_input',
    });

    await rig.scenario.sweepAfter(31);

    expect(rig.reasons()).toEqual(['session_lost']);

    await rig.hear({ seq: 2, status: 'working' });

    expect(rig.reasons()).toEqual(['session_lost', 'resumed']);
  });
});
