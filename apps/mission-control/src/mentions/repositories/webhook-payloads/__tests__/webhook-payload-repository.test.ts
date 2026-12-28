import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { webhookDeliveryTable } from '#src/connections/repositories/webhook-deliveries/webhook-deliveries-table.ts';
import { MentionsDatabase } from '#src/mentions/__tests__/support/mentions-database.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_webhook_payload_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleWebhookPayloadRepository', () => {
  it('gives back the body a stored delivery carried', async () => {
    const { database, payloads } = MentionsDatabase.required(store);
    await database.system.insert(webhookDeliveryTable).values({
      provider: 'github',
      deliveryId: 'delivery-1',
      event: 'issue_comment',
      action: 'created',
      payload: { comment: { body: 'hello' } },
    });

    expect(
      await payloads.payload({ provider: 'github', deliveryId: 'delivery-1' }),
    ).toEqual({ comment: { body: 'hello' } });
  });

  it('gives back nothing for a delivery that is not stored', async () => {
    const { payloads } = MentionsDatabase.required(store);

    expect(
      await payloads.payload({ provider: 'github', deliveryId: 'missing' }),
    ).toBeNull();
  });
});
