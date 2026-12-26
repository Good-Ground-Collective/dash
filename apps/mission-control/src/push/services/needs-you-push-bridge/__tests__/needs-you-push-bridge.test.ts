import { describe, expect, it } from 'vitest';

import { ExpectedContext } from '#src/push/__tests__/support/expected-context.ts';
import {
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { PushBridgeHarness } from '#src/push/__tests__/support/push-bridge-harness.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';

describe('LiveNeedsYouPushBridge for opened items', () => {
  it('queues one push for the owner of each opened item', () => {
    const bridged = new PushBridgeHarness();

    const first = NeedsYouEvents.needsInput({ id: 'item-1' });
    const second = NeedsYouEvents.needsInput({
      id: 'item-2',
      agentId: 'code-reviewer',
    });
    bridged.liveEvents.publish(
      NeedsYouEvents.opened({ userId: adaId, data: first }),
    );
    bridged.liveEvents.publish(
      NeedsYouEvents.opened({ userId: graceId, data: second }),
    );

    expect(bridged.deliveries.requests).toEqual([
      {
        userId: adaId,
        itemId: 'item-1',
        notification: {
          body: 'Which database should the migration target?',
          url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open&workspace=${NeedsYouEvents.WHOLE_WORKSPACE.workspaceId}`,
          title: 'Studio Mac',
          ...ExpectedContext.asked('item-1'),
        },
      },
      {
        userId: graceId,
        itemId: 'item-2',
        notification: expect.objectContaining({ title: 'code-reviewer' }),
      },
    ]);
  });

  it('pushes an item of a kind another module opens, as it is published', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish(
      NeedsYouEvents.opened({
        userId: adaId,
        data: {
          id: crypto.randomUUID(),
          kind: 'major_break',
          workflow: { repository: 'dash', name: 'Deploy' },
        },
      }),
    );

    expect(bridged.deliveries.requests).toEqual([
      {
        userId: adaId,
        itemId: expect.any(String),
        notification: expect.objectContaining({ body: 'dash · Deploy' }),
      },
    ]);
  });
});

describe('LiveNeedsYouPushBridge for permission asks', () => {
  it('queues a push for each permission ask on an item, keyed by the ask', () => {
    const bridged = new PushBridgeHarness();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();

    for (const questionId of [first, second, first]) {
      bridged.liveEvents.publish(
        NeedsYouEvents.opened({
          userId: adaId,
          data: NeedsYouEvents.permissionAsk({
            questionId,
            item: { id: 'item-1' },
          }),
        }),
      );
    }

    expect(
      bridged.deliveries.requests.map(({ itemId, questionId }) => [
        itemId,
        questionId,
      ]),
    ).toEqual([
      ['item-1', first],
      ['item-1', second],
      ['item-1', first],
    ]);
    expect(bridged.deliveries.requests[0]?.notification.title).toBe(
      'Studio Mac wants to run Bash',
    );
  });
});

describe('LiveNeedsYouPushBridge for asks announced together', () => {
  it('queues a push for each of two permission asks listed in one event, worded from its own command', () => {
    const bridged = new PushBridgeHarness();
    const newer = crypto.randomUUID();
    const older = crypto.randomUUID();
    const data = NeedsYouEvents.asking({
      item: { id: 'item-1' },
      asks: [
        NeedsYouEvents.permissionAskOf({ questionId: newer }),
        NeedsYouEvents.permissionAskOf({
          questionId: older,
          tool: 'Edit',
          command: 'sed -i s/a/b/ file',
        }),
      ],
    });

    bridged.liveEvents.publish(NeedsYouEvents.opened({ userId: adaId, data }));

    expect(
      bridged.deliveries.requests.map(({ questionId, notification }) => [
        questionId,
        notification.title,
        notification.body,
      ]),
    ).toEqual([
      [newer, 'Studio Mac wants to run Bash', 'pnpm test'],
      [older, 'Studio Mac wants to run Edit', 'sed -i s/a/b/ file'],
    ]);
  });

  it('queues the item push and a push for a permission ask listed behind a newer plain question', () => {
    const bridged = new PushBridgeHarness();
    const plain = crypto.randomUUID();
    const older = crypto.randomUUID();
    const data = NeedsYouEvents.asking({
      item: { id: 'item-1' },
      asks: [
        { questionId: plain },
        NeedsYouEvents.permissionAskOf({ questionId: older }),
      ],
    });

    bridged.liveEvents.publish(NeedsYouEvents.opened({ userId: adaId, data }));

    expect(bridged.deliveries.requests).toHaveLength(2);
    expect(bridged.deliveries.requests[0]).toMatchObject({
      itemId: 'item-1',
      notification: { title: 'Studio Mac' },
    });
    expect(bridged.deliveries.requests[0]).not.toHaveProperty('questionId');
    expect(bridged.deliveries.requests[1]).toMatchObject({
      questionId: older,
      notification: { title: 'Studio Mac wants to run Bash' },
    });
  });
});

describe('LiveNeedsYouPushBridge for a plain question', () => {
  it('keeps a plain question keyed by its item alone', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish(
      NeedsYouEvents.opened({
        userId: adaId,
        data: NeedsYouEvents.needsInput({ id: 'item-1' }),
      }),
    );

    expect(bridged.deliveries.requests[0]).not.toHaveProperty('questionId');
  });
});

describe('LiveNeedsYouPushBridge before its queue exists', () => {
  it('holds an item opened before release and queues it once on release, in order', () => {
    const bridged = new PushBridgeHarness({ released: false });

    for (const userId of [adaId, graceId]) {
      bridged.liveEvents.publish(
        NeedsYouEvents.opened({ userId, data: NeedsYouEvents.needsInput() }),
      );
    }
    expect(bridged.deliveries.requests).toEqual([]);

    bridged.bridge.release();
    bridged.bridge.release();

    expect(bridged.deliveries.requests.map(({ userId }) => userId)).toEqual([
      adaId,
      graceId,
    ]);
  });
});

describe('LiveNeedsYouPushBridge for everything else', () => {
  it('queues no push for a resolved item', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish(
      NeedsYouEvents.resolved({
        userId: adaId,
        data: NeedsYouEvents.needsInput({ resolvedAt: '2026-11-27T09:40:00Z' }),
      }),
    );

    expect(bridged.deliveries.requests).toEqual([]);
  });

  it('queues nothing for events that are not about Needs you or are not for one person', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish({
      type: 'briefing.ready',
      audience: { kind: 'person', userId: adaId },
      data: {},
    });
    bridged.liveEvents.publish({
      type: 'needs-you.opened',
      audience: NeedsYouEvents.WHOLE_WORKSPACE,
      data: NeedsYouEvents.needsInput(),
    });

    expect(bridged.deliveries.requests).toEqual([]);
  });
});

describe('LiveNeedsYouPushBridge for kinds that are never pushed', () => {
  it.each(NeedsYouEvents.silentItems())(
    'queues nothing for $reason',
    ({ data }) => {
      const bridged = new PushBridgeHarness();

      bridged.liveEvents.publish(
        NeedsYouEvents.opened({ userId: adaId, data }),
      );

      expect(bridged.deliveries.requests).toEqual([]);
    },
  );
});

describe('LiveNeedsYouPushBridge clearing what resolved or closed', () => {
  it('clears the item when it resolves and the question when it closes', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish(
      NeedsYouEvents.resolved({
        userId: adaId,
        data: NeedsYouEvents.needsInput({ id: 'item-1' }),
      }),
    );
    bridged.liveEvents.publish(
      NeedsYouEvents.questionClosed({ userId: graceId, questionId: 'q-1' }),
    );

    expect(bridged.deliveries.clears).toEqual([
      { userId: adaId, collapseIds: ['item-1'], key: 'item-1' },
      { userId: graceId, collapseIds: ['q-1'], key: 'question:q-1' },
    ]);
  });

  it('clears nothing for a resolved item of a silent kind', () => {
    const bridged = new PushBridgeHarness();

    for (const kind of [
      'stopped_responding',
      'artifact_to_look_at',
      'jira_due_issue',
    ]) {
      bridged.liveEvents.publish(
        NeedsYouEvents.resolved({
          userId: adaId,
          data: { id: crypto.randomUUID(), kind },
        }),
      );
    }

    expect(bridged.deliveries.clears).toEqual([]);
  });

  it('clears nothing for events without an id or for the whole workspace', () => {
    const bridged = new PushBridgeHarness();

    bridged.liveEvents.publish(
      NeedsYouEvents.resolved({ userId: adaId, data: { kind: 'needs_input' } }),
    );
    bridged.liveEvents.publish({
      type: 'question.closed',
      audience: { kind: 'person', userId: adaId },
      data: {},
    });
    bridged.liveEvents.publish({
      ...NeedsYouEvents.questionClosed({ userId: adaId, questionId: 'q-1' }),
      audience: NeedsYouEvents.WHOLE_WORKSPACE,
    });

    expect(bridged.deliveries.clears).toEqual([]);
  });
});

describe('LiveNeedsYouPushBridge when queueing fails', () => {
  it.each([
    {
      name: 'a push',
      ids: [adaId, graceId],
      event: (userId: string) =>
        NeedsYouEvents.opened({ userId, data: NeedsYouEvents.needsInput() }),
    },
    {
      name: 'a clear',
      ids: ['q-1', 'q-2'],
      want: ['question:q-1', 'question:q-2'],
      event: (questionId: string) =>
        NeedsYouEvents.questionClosed({ userId: adaId, questionId }),
    },
  ])('keeps listening if $name fails', async ({ ids, want = ids, event }) => {
    const liveEvents = new InProcessLiveEvents();
    const attempts: string[] = [];
    const fail = async (props: { userId: string; key?: string }) => {
      attempts.push(props.key ?? props.userId);
      throw new Error('The queue is down');
    };
    const bridge = new LiveNeedsYouPushBridge({
      liveEvents,
      workflows: { deliver: fail, clear: fail },
      webOrigin: 'https://dash.example.com',
    });
    bridge.start();
    bridge.release();
    ids.forEach((id) => liveEvents.publish(event(id)));
    await new Promise(setImmediate);
    expect(attempts).toEqual(want);
  });
});
