import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { LockGate } from '#src/questions/__tests__/support/lock-gate.ts';
import { AskingSessionWorld } from '#src/questions/services/session-questions/__tests__/support/asking-session-world.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_session_asking',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'Postgres items that ask a question, on a heartbeat',
  () => {
    it('keeps the session item and its asks when a working heartbeat follows the question', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const { questionId, itemId } = await world.ask();

      await world.heartbeat({ status: 'working' });

      expect(await world.stored(itemId)).toMatchObject({ resolvedAt: null });
      expect(await world.statusOf(questionId)).toBe('open');
      expect(await world.listed()).toMatchObject([
        { id: itemId, asks: [{ questionId }] },
      ]);
    });

    it('keeps a subagent item and its asks when the subagent reports working', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      await world.heartbeat({ agentId: 'plan-1' });
      const { questionId, itemId } = await world.ask('plan-1');

      await world.heartbeat({ agentId: 'plan-1', status: 'working' });
      await world.heartbeat({ status: 'working' });

      expect(await world.stored(itemId)).toMatchObject({ resolvedAt: null });
      expect(await world.statusOf(questionId)).toBe('open');
      expect(await world.listed()).toMatchObject([
        { id: itemId, agentId: 'plan-1', asks: [{ questionId }] },
      ]);
    });

    it('still resolves an item a question heartbeat opened when the next heartbeat is not asking', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat({
        status: 'question',
        question: { text: 'Which?' },
      });
      const [item] = await world.listed();
      if (item === undefined)
        throw new TypeError('The heartbeat opened no item');

      await world.heartbeat({ status: 'working' });

      expect(await world.stored(item.id)).toMatchObject({
        resolvedReason: 'answered',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Postgres subagent items that ask a question, when the subagent completes',
  () => {
    it('keeps a subagent item and its asks when the subagent reports complete while the session works', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      await world.heartbeat({ agentId: 'plan-1' });
      const { questionId, itemId } = await world.ask('plan-1');

      await world.heartbeat({ agentId: 'plan-1', status: 'complete' });
      await world.heartbeat({ status: 'working' });

      expect(await world.stored(itemId)).toMatchObject({ resolvedAt: null });
      expect(await world.statusOf(questionId)).toBe('open');
      expect(await world.listed()).toMatchObject([
        { id: itemId, agentId: 'plan-1', asks: [{ questionId }] },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Postgres items that ask a question, when it closes or the session ends',
  () => {
    it('resolves the item as answered once its last open question closes', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const first = await world.ask();
      const second = await world.ask();
      await world.heartbeat({ status: 'working' });

      await world.closeFromTerminal(first.questionId);

      expect(first.itemId).toBe(second.itemId);
      expect(await world.stored(first.itemId)).toMatchObject({
        resolvedAt: null,
      });

      await world.closeFromTerminal(second.questionId);

      expect(await world.stored(first.itemId)).toMatchObject({
        resolvedReason: 'answered',
      });
      expect(await world.listed()).toEqual([]);
    });

    it('resolves the items and cancels their questions when the session ends', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      await world.heartbeat({ agentId: 'plan-1' });
      const own = await world.ask();
      const subagent = await world.ask('plan-1');
      await world.heartbeat({ status: 'working' });

      await world.heartbeat({ status: 'complete' });

      expect(await world.stored(own.itemId)).toMatchObject({
        resolvedReason: 'session_ended',
      });
      expect(await world.stored(subagent.itemId)).toMatchObject({
        resolvedReason: 'session_ended',
      });
      expect(await world.statusOf(own.questionId)).toBe('cancelled');
      expect(await world.statusOf(subagent.questionId)).toBe('cancelled');
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Postgres items that ask a question, when the watchdog marks the session lost',
  () => {
    it('leaves the open question and its item alone, with no stopped item beside it', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const { questionId, itemId } = await world.ask();
      await world.goQuiet();

      await world.watchdog.sweep({ now: new Date() });

      expect(await world.sessionIsLost()).toBe(true);
      expect(await world.stored(itemId)).toMatchObject({ resolvedAt: null });
      expect(await world.statusOf(questionId)).toBe('open');
      expect(await world.listed()).toMatchObject([
        { id: itemId, kind: 'needs_input' },
      ]);
    });

    it('resolves the other items, opens the stopped item when its slot is free, and spares an asked subagent', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const sessionItemId = await world.openUnaskedItem();
      await world.heartbeat({ agentId: 'plan-1' });
      const subagent = await world.ask('plan-1');
      await world.goQuiet();

      await world.watchdog.sweep({ now: new Date() });

      const listed = await world.listed();
      expect(await world.sessionIsLost()).toBe(true);
      expect(listed.map((item) => item.kind).toSorted()).toEqual([
        'needs_input',
        'stopped_responding',
      ]);
      expect(listed).toContainEqual(
        expect.objectContaining({ id: subagent.itemId }),
      );
      expect(await world.stored(sessionItemId)).toMatchObject({
        resolvedReason: 'session_lost',
      });
      expect(await world.statusOf(subagent.questionId)).toBe('open');
    });

    it('cancels the questions whose items are already gone', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const { questionId, itemId } = await world.ask();
      await world.items.resolveItem({
        transaction: AgentQuestionsDatabase.required(store).database.system,
        id: itemId,
        reason: 'dismissed',
      });
      await world.goQuiet();

      await world.watchdog.sweep({ now: new Date() });

      expect(await world.statusOf(questionId)).toBe('cancelled');
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Postgres items that ask a question, when a heartbeat races a close',
  () => {
    it('leaves the item open while the heartbeat decides, and resolves it when the close that waited behind it finishes', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const { questionId, itemId } = await world.ask();
      const held = world.triage.holdNext();
      const heartbeat = world.heartbeat({ status: 'working' });
      await held;

      const closing = world.closeFromTerminal(questionId);
      const waited = await LockGate.stillWaiting(closing);
      const during = await world.stored(itemId);
      world.triage.release();
      await heartbeat;
      await closing;

      expect(waited).toBe(true);
      expect(during).toMatchObject({ resolvedAt: null });
      expect(world.triage.outcomes.at(-1)?.resolved).toEqual([]);
      expect(await world.statusOf(questionId)).toBe('answered');
      expect(await world.stored(itemId)).toMatchObject({
        resolvedReason: 'answered',
      });
    });

    it('does not strand the item when a heartbeat waits behind a question that is closing', async () => {
      const world = await AskingSessionWorld.open(
        AgentQuestionsDatabase.required(store),
      );
      await world.heartbeat();
      const { questionId, itemId } = await world.ask();
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const closing = world.closeFromTerminal(questionId, {
        entered,
        release: release.promise,
      });
      await entered.promise;

      const heartbeat = world.heartbeat({ status: 'working' });
      const waited = await LockGate.stillWaiting(heartbeat);
      release.resolve();
      await Promise.all([closing, heartbeat]);

      expect(waited).toBe(true);
      expect(await world.statusOf(questionId)).toBe('answered');
      expect(await world.stored(itemId)).toMatchObject({
        resolvedReason: 'answered',
      });
      expect(await world.listed()).toEqual([]);
    });
  },
);
