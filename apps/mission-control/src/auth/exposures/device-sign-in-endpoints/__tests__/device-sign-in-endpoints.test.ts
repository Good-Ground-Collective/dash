import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { mintDeviceTokenResponseSchema } from '#src/auth/contracts/device-sign-in.ts';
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

  it('starts the phone in the workspace of the sign-in it was minted from', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();

    const response = await harness.post({
      path: '/device-tokens/mint',
      cookie,
      body: { name: 'Seth’s iPhone', platform: 'ios' },
    });
    const { token } = mintDeviceTokenResponseSchema.parse(
      await response.json(),
    );

    await expect(
      harness.auth.identity.session({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      }),
    ).resolves.toMatchObject({ workspaceId: foundingWorkspaceId });
  });
});
