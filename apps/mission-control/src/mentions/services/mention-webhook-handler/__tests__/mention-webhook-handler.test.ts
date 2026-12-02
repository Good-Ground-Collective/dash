import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DispatchedDelivery } from '#src/connections/contracts/webhook-events.ts';
import type { MentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';
import { MentionWebhookHandler } from '#src/mentions/services/mention-webhook-handler/mention-webhook-handler.ts';

const delivery: DispatchedDelivery = {
  provider: 'github',
  deliveryId: 'delivery-1',
  event: 'issue_comment',
  action: 'created',
  installationId: '777',
  installationChange: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MentionWebhookHandler', () => {
  it('hands the delivery to the deliveries that collect its mentions', async () => {
    const step = vi
      .spyOn(DBOS, 'runStep')
      .mockImplementation(async (run) => run());
    const collected: DispatchedDelivery[] = [];
    const deliveries: MentionDeliveries = {
      collectFrom: async (props) => {
        collected.push(props);
        return 1;
      },
    };
    const handler = new MentionWebhookHandler({
      event: 'issue_comment',
      actions: ['created', 'edited'],
      deliveries,
    });

    await handler.handle(delivery);

    expect(step).toHaveBeenCalledOnce();
    expect(collected).toEqual([delivery]);
    expect(handler).toMatchObject({
      provider: 'github',
      event: 'issue_comment',
      actions: ['created', 'edited'],
    });
  });
});
