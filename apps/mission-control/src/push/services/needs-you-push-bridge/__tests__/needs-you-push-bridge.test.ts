import { describe, expect, it } from 'vitest';

import { ExpectedContext } from '#src/push/__tests__/support/needs-you-notification-context.ts';
import {
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';
import type { PushDeliveryWorkflows } from '#src/push/services/push-delivery-workflows/push-delivery-workflows.ts';

class RecordedDeliveries implements Pick<PushDeliveryWorkflows, 'deliver'> {
  readonly requests: {
    userId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }[] = [];

  async deliver(props: {
    userId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }): Promise<void> {
    this.requests.push(props);
  }
}

const expected = {
  body: 'Which database should the migration target?',
  url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open`,
};

class Bridged {
  readonly liveEvents = new InProcessLiveEvents();
  readonly deliveries = new RecordedDeliveries();

  readonly bridge = new LiveNeedsYouPushBridge({
    liveEvents: this.liveEvents,
    workflows: this.deliveries,
    webOrigin: 'https://dash.example.com',
  });

  constructor(props: { released?: boolean } = {}) {
    this.bridge.start();
    if (props.released !== false) {
      this.bridge.release();
    }
  }
}

describe('LiveNeedsYouPushBridge for opened items', () => {
  it('queues one push for the owner of each opened item', () => {
    const bridged = new Bridged();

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
          ...expected,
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
    const bridged = new Bridged();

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
    const bridged = new Bridged();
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
    const bridged = new Bridged();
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
    const bridged = new Bridged();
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
    const bridged = new Bridged();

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
    const bridged = new Bridged({ released: false });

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
  it('queues nothing for a resolved item', () => {
    const bridged = new Bridged();

    bridged.liveEvents.publish(
      NeedsYouEvents.resolved({
        userId: adaId,
        data: NeedsYouEvents.needsInput({ resolvedAt: '2026-11-27T09:40:00Z' }),
      }),
    );

    expect(bridged.deliveries.requests).toEqual([]);
  });

  it('queues nothing for events that are not about Needs you or are not for one person', () => {
    const bridged = new Bridged();

    bridged.liveEvents.publish({
      type: 'briefing.ready',
      audience: { kind: 'person', userId: adaId },
      data: {},
    });
    bridged.liveEvents.publish({
      type: 'needs-you.opened',
      audience: { kind: 'workspace' },
      data: NeedsYouEvents.needsInput(),
    });

    expect(bridged.deliveries.requests).toEqual([]);
  });

  it('keeps listening after queueing a push fails', async () => {
    const liveEvents = new InProcessLiveEvents();
    const attempts: string[] = [];
    const bridge = new LiveNeedsYouPushBridge({
      liveEvents,
      workflows: {
        deliver: async (props) => {
          attempts.push(props.userId);
          throw new Error('The queue is down');
        },
      },
      webOrigin: 'https://dash.example.com',
    });
    bridge.start();
    bridge.release();

    for (const userId of [adaId, graceId]) {
      liveEvents.publish(
        NeedsYouEvents.opened({ userId, data: NeedsYouEvents.needsInput() }),
      );
    }
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(attempts).toEqual([adaId, graceId]);
  });
});

describe('LiveNeedsYouPushBridge for kinds that are never pushed', () => {
  it.each([
    {
      reason: 'a due Jira issue, since a sync can open dozens at once',
      data: {
        id: crypto.randomUUID(),
        kind: 'jira_due_issue',
        issue: {
          key: 'DL-10',
          summary: 'Draft the synthetic report',
          url: 'https://example.atlassian.net/browse/DL-10',
          dueDate: '2026-11-27',
        },
      },
    },
    {
      reason: 'a session that stopped responding, which the Agents page shows',
      data: NeedsYouEvents.needsInput({ kind: 'stopped_responding' }),
    },
    {
      reason: 'an artifact an agent made without a question, which is quiet',
      data: {
        id: crypto.randomUUID(),
        kind: 'artifact_to_look_at',
        artifactId: crypto.randomUUID(),
        title: 'Synthetic mockup',
        thumbnailUrl: null,
        agentName: 'Synthetic agent',
      },
    },
  ])('queues nothing for $reason', ({ data }) => {
    const bridged = new Bridged();

    bridged.liveEvents.publish(NeedsYouEvents.opened({ userId: adaId, data }));

    expect(bridged.deliveries.requests).toEqual([]);
  });
});
