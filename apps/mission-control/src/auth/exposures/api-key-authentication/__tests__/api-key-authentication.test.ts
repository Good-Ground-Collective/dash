import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import { ApiKeyAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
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

    const authentication = new ApiKeyAuthentication({
      identity: harness.auth.identity,
      serviceAccounts: harness.auth.serviceAccounts,
    });
    // SAFETY: the hook reads only `headers`, which this object supplies.
    const request = {
      headers: { authorization: `Bearer ${created.apiKey.secret}` },
    } as FastifyRequest;

    await authentication.require('heartbeat:write')(request);

    expect(authentication.caller(request).hue).toBe('rose');
  });
});
