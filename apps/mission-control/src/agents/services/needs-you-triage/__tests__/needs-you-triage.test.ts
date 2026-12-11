import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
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
import { ReasonRig } from '#src/agents/services/needs-you-triage/__tests__/support/reason-rig.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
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
      questions: new RecordedSessionQuestions(),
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

describe('Needs you triage items that still ask a question', () => {
  async function askedItem(rig: ReasonRig): Promise<string> {
    await rig.hear({ seq: 1 });
    const item = await rig.scenario.needsYouItems.open({
      reportedBy,
      sessionId,
      agentId: null,
      question: null,
      kind: 'needs_input',
    });
    if (item === null) throw new Error('Missing item');
    rig.scenario.sessionQuestions.askedItems.add(item.id);
    return item.id;
  }

  it('leaves the item open when a heartbeat is no longer asking', async () => {
    const rig = await ReasonRig.open();
    await askedItem(rig);

    await rig.hear({ seq: 2, status: 'working' });

    expect(rig.reasons()).toEqual([]);
  });

  it('resolves the item as session ended when the session ends, whatever is asked', async () => {
    const rig = await ReasonRig.open();
    await askedItem(rig);

    await rig.hear({ seq: 2, status: 'complete' });

    expect(rig.reasons()).toEqual(['session_ended']);
  });

  it('keeps the item and its questions when the session is lost, and opens no stopped item beside it', async () => {
    const rig = await ReasonRig.open();
    const itemId = await askedItem(rig);
    const { sessionQuestions } = rig.scenario;
    sessionQuestions.open.set(`${reportedBy}/${sessionId}`, [
      {
        questionId: '00000000-0000-4000-8000-0000000000c2',
        sessionId,
        needsYouItemId: itemId,
      },
    ]);

    await rig.scenario.sweepAfter(31);

    expect(rig.reasons()).toEqual([]);
    expect(sessionQuestions.cancelCalls).toMatchObject([{ sparing: [itemId] }]);
    expect(sessionQuestions.announced).toEqual([]);
    expect(rig.scenario.needsYouItems.items.map((item) => item.kind)).toEqual([
      'needs_input',
    ]);
  });
});

const askedQuestion = {
  questionId: '00000000-0000-4000-8000-0000000000c1',
  sessionId,
  needsYouItemId: '00000000-0000-4000-8000-0000000000d1',
};

describe('Needs you triage session questions', () => {
  it.each(['complete', 'failed', 'error'] as const)(
    'cancels the session’s open questions in the same transaction when the session ends %s, and announces them to the owner',
    async (status) => {
      const rig = await ReasonRig.open();
      const { sessionQuestions } = rig.scenario;
      sessionQuestions.open.set(`${reportedBy}/${sessionId}`, [askedQuestion]);
      // SAFETY: the in-memory repositories ignore the transaction handle, so an empty object stands for it.
      const transaction = {} as DatabaseExecutor;
      await rig.scenario.hear({ seq: 1, status });
      const [state] = await rig.scenario.records.listUpdatedSince({
        since: new Date(0),
      });
      if (state === undefined) throw new Error('Missing session');

      const outcome = await rig.triage.triage({ state, transaction });
      await rig.triage.announce(outcome);

      expect(outcome.cancelled).toEqual([askedQuestion]);
      expect(sessionQuestions.cancelCalls).toEqual([
        { principalId: reportedBy, sessionId, transaction },
      ]);
      expect(sessionQuestions.announced).toEqual([
        { ownerUserId: reporterOwnerId, cancelled: [askedQuestion] },
      ]);
    },
  );

  it.each([
    ['a heartbeat that leaves the session working', { seq: 1 }],
    [
      'a subagent that ends',
      { seq: 1, agentId: 'plan-1', status: 'complete' as const },
    ],
  ])('leaves the session’s questions open on %s', async (_label, payload) => {
    const rig = await ReasonRig.open();

    await rig.announceHeard(payload);

    expect(rig.scenario.sessionQuestions.cancelCalls).toEqual([]);
    expect(rig.scenario.sessionQuestions.announced).toEqual([]);
  });

  it('cancels the session’s open questions when the watchdog marks it lost, and announces them', async () => {
    const rig = await ReasonRig.open();
    const { sessionQuestions } = rig.scenario;
    await rig.hear({ seq: 1 });
    sessionQuestions.open.set(`${reportedBy}/${sessionId}`, [askedQuestion]);

    await rig.scenario.sweepAfter(31);

    expect(sessionQuestions.cancelCalls).toMatchObject([
      { principalId: reportedBy, sessionId },
    ]);
    expect(sessionQuestions.announced).toEqual([
      { ownerUserId: reporterOwnerId, cancelled: [askedQuestion] },
    ]);
  });

  it('announces no question close for a lost session that had no open questions', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({ seq: 1 });

    await rig.scenario.sweepAfter(31);

    expect(rig.scenario.sessionQuestions.announced).toEqual([]);
  });
});

describe('Needs you triage after a request was dismissed', () => {
  async function dismissedRequest(rig: ReasonRig, text: string) {
    await rig.hear({ seq: 1, status: 'question', question: { text } });
    const [item] = rig.scenario.needsYouItems.items;
    await rig.scenario.needsYouItems.dismissFor({
      id: item?.id ?? '',
      userId: reporterOwnerId,
    });
    return item?.id ?? '';
  }

  it('lists a different question that follows with no heartbeat between, and announces it', async () => {
    const rig = await ReasonRig.open();
    const first = await dismissedRequest(rig, 'Allow rm -rf?');

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow git push?' },
    });

    const listed = await rig.scenario.needsYouItems.listOpen({
      userId: reporterOwnerId,
    });
    expect(listed).toMatchObject([
      { question: { text: 'Allow git push?' }, resolvedAt: null },
    ]);
    expect(listed[0]?.id).not.toBe(first);
    expect(rig.reasons()).toEqual(['answered']);
  });

  it('keeps the request dismissed and opens nothing when a heartbeat repeats the same question', async () => {
    const rig = await ReasonRig.open();
    await dismissedRequest(rig, 'Allow rm -rf?');

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow rm -rf?' },
    });

    expect(
      await rig.scenario.needsYouItems.listOpen({ userId: reporterOwnerId }),
    ).toEqual([]);
    expect(rig.scenario.needsYouItems.items).toHaveLength(1);
    expect(rig.reasons()).toEqual([]);
  });

  it('does not close a dismissed request that still has an open mailbox question', async () => {
    const rig = await ReasonRig.open();
    const first = await dismissedRequest(rig, 'Allow rm -rf?');
    rig.scenario.sessionQuestions.askedItems.add(first);

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow git push?' },
    });

    expect(rig.scenario.needsYouItems.items).toMatchObject([
      { id: first, resolvedAt: null },
    ]);
    expect(rig.reasons()).toEqual([]);
  });
});
