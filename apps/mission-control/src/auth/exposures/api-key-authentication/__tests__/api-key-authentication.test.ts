import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';

describe('ApiKeyAuthentication caller', () => {
  it('hands the caller the account’s hue', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const created = await harness.createAccount({
      cookie,
      account: {
        kind: 'bench',
        name: 'Studio Mac',
        benchId: 'studio-mac',
        description: 'The desk machine',
        hue: 'rose',
        scopes: ['heartbeat:write'],
      },
    });

    const caller = await harness.auth.serviceAccounts.authenticate({
      context: await harness.auth.identity.auth.$context,
      key: created.apiKey.secret,
      scope: 'heartbeat:write',
    });

    expect(caller.hue).toBe('rose');
  });
});
