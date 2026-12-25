import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  fixedNow,
  webOrigin,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  acmeUserInstallation,
  globexProfile,
} from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  globexRequested,
  InstallRequestReads,
} from '#src/connections/__tests__/support/install-request-reads.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const reads = new InstallRequestReads();
const ada = {
  workspaceId: foundingWorkspaceId,
  userId: adaId,
  provider: 'github',
};

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  await reads.stopAll();
  vi.useRealTimers();
});

describe('RequestedAccounts', () => {
  it('records a request made through a targeted link and lists it as requested', async () => {
    const harness = await reads.linked();

    const response = await InstallRequestReads.requestGlobex(harness);

    expect(response.headers.location).toBe(
      `${webOrigin}/setup/github?connect=requested&provider=github`,
    );
    await expect(InstallRequestReads.listed(harness)).resolves.toContainEqual(
      globexRequested,
    );
  });

  it('clears the request once the installation appears to the person', async () => {
    const harness = await reads.linked();
    await InstallRequestReads.requestGlobex(harness);
    harness.flow.visible = [
      {
        ...acmeUserInstallation,
        externalId: '43',
        account: { ...globexProfile, role: 'member' },
      },
    ];

    const listed = await InstallRequestReads.listed(harness);

    expect(
      listed.find(({ account }) => account.login === 'globex'),
    ).toMatchObject({
      account: { role: 'member' },
      install: { state: 'installed' },
    });
    await expect(
      harness.installRequests.list(ada),
    ).resolves.toEqual([]);
  });

  it('keeps a request whose account fails to load, without listing it', async () => {
    const harness = await reads.linked();
    await InstallRequestReads.requestGlobex(harness);
    harness.flow.unreadableAccounts.add('7070');

    const listed = await InstallRequestReads.listed(harness);

    expect(listed.map(({ account }) => account.login)).toEqual(['octocat']);
    await expect(
      harness.installRequests.list(ada),
    ).resolves.toHaveLength(1);
  });

  it('clears a request for an account that no longer exists', async () => {
    const harness = await reads.linked();
    await InstallRequestReads.requestGlobex(harness);
    harness.flow.organizations = [];

    await InstallRequestReads.listed(harness);

    await expect(
      harness.installRequests.list(ada),
    ).resolves.toEqual([]);
  });
});

describe('RequestedAccounts asked again', () => {
  it('offers a requested account’s install link again, and asking again moves requestedAt', async () => {
    const harness = await reads.linked();
    await InstallRequestReads.requestGlobex(harness);
    const first = await InstallRequestReads.listed(harness);
    const requested = first.find(({ account }) => account.login === 'globex');
    if (requested?.install.state !== 'requested') {
      throw new Error('Expected globex to read as requested');
    }
    expect(requested.install.requestedAt).toBe(fixedNow.toISOString());

    vi.setSystemTime(fixedNow.getTime() + 60_000);
    await (
      await harness.start()
    ).inject({
      url: `/integrations/github/setup?setup_action=request&state=${ConnectionsHarness.stateOf(requested.install.installUrl)}`,
      headers: ConnectionsHarness.cookie(adaId),
    });

    const again = await InstallRequestReads.listed(harness);
    expect(
      again.find(({ account }) => account.login === 'globex')?.install,
    ).toMatchObject({
      state: 'requested',
      requestedAt: new Date(fixedNow.getTime() + 60_000).toISOString(),
    });
    expect(harness.installRequests.requests.size).toBe(1);
  });
});

describe('RequestedAccounts reading many requests', () => {
  it('reads at most five requested profiles at a time', async () => {
    const harness = await reads.linked();
    const organizations = Array.from({ length: 12 }, (_, index) => ({
      ...globexProfile,
      externalId: String(9000 + index),
      login: `org-${String(index)}`,
    }));
    harness.flow.organizations = organizations;
    for (const { externalId } of organizations) {
      await harness.installRequests.record({
        ...ada,
        accountExternalId: externalId,
      });
    }

    const listed = await InstallRequestReads.listed(harness);

    expect(
      listed.filter(({ account }) => account.login.startsWith('org-')),
    ).toHaveLength(12);
    expect(harness.flow.peakAccountReads).toBe(5);
  });
});

describe('RequestedAccounts through an expired link', () => {
  it('says a request through a link that expired wasn’t recorded, and lists nothing', async () => {
    const harness = await reads.linked();

    const response = await InstallRequestReads.requestGlobex(harness, {
      lateByMs: 11 * 60 * 1000,
    });

    expect(response.headers.location).toBe(
      `${webOrigin}/setup/github?connect=error&provider=github&reason=request-unrecorded`,
    );
    expect(harness.installRequests.requests.size).toBe(0);
  });
});

describe('RequestedAccounts from GitHub’s own picker', () => {
  it('treats a request with no state as an ordinary request, and records nothing', async () => {
    const harness = await reads.linked();

    const response = await (
      await harness.start()
    ).inject({
      url: '/integrations/github/setup?setup_action=request',
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(response.headers.location).toBe(
      `${webOrigin}/setup/github?connect=requested&provider=github`,
    );
    expect(harness.installRequests.requests.size).toBe(0);
  });
});

describe('RequestedAccounts through a link Dash didn’t issue', () => {
  it('says a request with an unreadable state wasn’t recorded, and lists nothing', async () => {
    const harness = await reads.linked();

    const response = await (
      await harness.start()
    ).inject({
      url: '/integrations/github/setup?setup_action=request&state=not-a-real-state',
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(response.headers.location).toBe(
      `${webOrigin}/setup/github?connect=error&provider=github&reason=request-unrecorded`,
    );
    expect(harness.installRequests.requests.size).toBe(0);
  });
});
