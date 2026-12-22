import { describe, expect, it, vi } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';

describe('DeviceSignInEndpoints mint', () => {
  it('issues no device when another request has already claimed the session', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const context = await harness.auth.identity.auth.$context;
    vi.spyOn(context.adapter, 'deleteMany').mockResolvedValue(0);
    const issue = vi.spyOn(harness.deviceRegistry, 'issue');

    const response = await harness.post({
      path: '/device-tokens/mint',
      cookie,
      body: { name: 'Seth’s iPhone', platform: 'ios' },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: 'SESSION_ALREADY_SPENT',
    });
    expect(issue).not.toHaveBeenCalled();
  });
});
