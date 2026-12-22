import { describe, expect, it } from 'vitest';

import { Bridged } from '#src/push/__tests__/support/bridged.ts';
import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';

describe('LiveNeedsYouPushBridge clearing what resolved or closed', () => {
  it('clears the item when it resolves', () => {
    const bridged = new Bridged();

    bridged.liveEvents.publish(
      NeedsYouEvents.resolved({
        userId: adaId,
        data: NeedsYouEvents.needsInput({ id: 'item-1' }),
      }),
    );

    expect(bridged.deliveries.clears).toEqual([
      { userId: adaId, collapseIds: ['item-1'], key: 'item-1' },
    ]);
  });

  it('clears nothing for a resolved item of a silent kind', () => {
    const bridged = new Bridged();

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

  it('clears the question when it closes', () => {
    const bridged = new Bridged();

    bridged.liveEvents.publish(
      NeedsYouEvents.questionClosed({ userId: graceId, questionId: 'q-1' }),
    );

    expect(bridged.deliveries.clears).toEqual([
      { userId: graceId, collapseIds: ['q-1'], key: 'question:q-1' },
    ]);
  });

  it('clears nothing for events without an id or for the whole workspace', () => {
    const bridged = new Bridged();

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
      audience: { kind: 'workspace' },
    });

    expect(bridged.deliveries.clears).toEqual([]);
  });
});

describe('LiveNeedsYouPushBridge when clearing fails', () => {
  it('keeps listening after queueing a clear fails', async () => {
    const liveEvents = new InProcessLiveEvents();
    const attempts: string[] = [];
    const bridge = new LiveNeedsYouPushBridge({
      liveEvents,
      workflows: {
        deliver: async () => undefined,
        clear: async (props) => {
          attempts.push(props.key);
          throw new Error('The queue is down');
        },
      },
      webOrigin: 'https://dash.example.com',
    });
    bridge.start();
    bridge.release();

    for (const questionId of ['q-1', 'q-2']) {
      liveEvents.publish(
        NeedsYouEvents.questionClosed({ userId: adaId, questionId }),
      );
    }
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(attempts).toEqual(['question:q-1', 'question:q-2']);
  });
});
