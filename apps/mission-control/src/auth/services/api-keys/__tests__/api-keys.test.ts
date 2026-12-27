import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { PluginApiKeys } from '#src/auth/services/api-keys/api-keys.ts';

describe('PluginApiKeys.listFor', () => {
  it('lists keys created at the same time by id', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { serviceAccount } = await harness.createAccount({
      cookie,
      account: {
        kind: 'bench',
        name: 'Studio Mac',
        benchId: 'studio-mac',
        description: 'The desk machine',
        scopes: ['heartbeat:write'],
      },
    });
    await harness.post({
      path: '/service-accounts/keys/create',
      cookie,
      body: { serviceAccountId: serviceAccount.id },
    });
    const createdAt = new Date('2026-11-26T08:00:00.000Z');
    for (const row of harness.tables.apikey) {
      Object.assign(row, { createdAt });
    }
    const byId = harness.tables.apikey.map((row) => String(row.id)).toSorted();
    harness.tables.apikey.sort((left, right) =>
      String(right.id).localeCompare(String(left.id)),
    );

    const keys = await new PluginApiKeys({ prefix: 'dash_dev_' }).listFor({
      context: await harness.auth.identity.auth.$context,
      principalIds: [serviceAccount.id],
    });

    expect(byId, 'got the stored keys, wanted two').toHaveLength(2);
    expect(
      keys.get(serviceAccount.id)?.map(({ id }) => id),
      'got the listed key ids, wanted them by id',
    ).toEqual(byId);
  });
});
