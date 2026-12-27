import { GrantRevokedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  OwnedConnectionsSubject,
  redirectUrl,
} from '#src/connections/__tests__/support/owned-connections/owned-connections-subject.ts';
import {
  AccountLinkedElsewhereError,
  AccountNotLinkedError,
  GithubAuthorizeAgainError,
} from '#src/connections/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const graceId = '00000000-0000-4000-8000-00000000000b';

const ordinary = { userId: adaId };
const patient = { userId: adaId, minimumLifetimeMs: 15 * 60_000 };

afterEach(() => {
  vi.useRealTimers();
});

describe('OwnedConnections userGrant', () => {
  it('returns the stored token while it is fresh', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });

    await expect(
      subject.owned.userGrant({ userId: adaId }),
    ).resolves.toMatchObject({ accessToken: 'access-1' });
    expect(subject.flow.refreshed).toEqual([]);
  });

  it('refreshes an expired token and keeps the new one', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    OwnedConnectionsSubject.setClock('2026-11-26T21:00:00Z');
    const later = subject.build();

    await expect(later.userGrant({ userId: adaId })).resolves.toMatchObject({
      accessToken: 'access-2',
    });
    await expect(later.userGrant({ userId: adaId })).resolves.toMatchObject({
      accessToken: 'access-2',
    });
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });

  it('asks for a new authorization once the refresh token has expired too', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    OwnedConnectionsSubject.setClock('2027-06-01T00:00:00Z');
    const muchLater = subject.build();

    await expect(muchLater.userGrant({ userId: adaId })).resolves.toBeNull();
  });

  it('asks for a new authorization after the auth secret rotates', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    const rotated = subject.build({
      secret: 'a-rotated-secret-that-is-32-characters',
    });

    await expect(rotated.userGrant({ userId: adaId })).resolves.toBeNull();
  });
});

describe('OwnedConnections refused grants', () => {
  it('asks for a new authorization when the provider refuses the refresh token', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    subject.flow.refusesRefresh = true;
    OwnedConnectionsSubject.setClock('2026-11-26T21:00:00Z');

    await expect(
      subject.owned.userGrant({ userId: adaId }),
    ).resolves.toBeNull();
  });

  it('spends the refresh token once when requests arrive together', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    OwnedConnectionsSubject.setClock('2026-11-26T21:00:00Z');

    const grants = await Promise.all([
      subject.owned.userGrant({ userId: adaId }),
      subject.owned.userGrant({ userId: adaId }),
    ]);

    expect(grants.map((grant) => grant?.accessToken)).toEqual([
      'access-2',
      'access-2',
    ]);
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });

  it('treats a refused token as unlinked when recording an installation', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    subject.flow.revoked.add('access-1');

    await expect(
      subject.owned.recordInstallation({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        installationId: '42',
      }),
    ).rejects.toThrow(AccountNotLinkedError);
  });
});

describe('OwnedConnections writeAsPerson', () => {
  it('resolves with what the write returns, given the person’s token', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });

    await expect(
      subject.owned.writeAsPerson({
        userId: adaId,
        write: async (accessToken) => `posted with ${accessToken}`,
      }),
    ).resolves.toBe('posted with access-1');
  });

  it('asks the person to authorize again when they have no grant', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    const write = vi.fn(async () => 'posted');

    const attempt = subject.owned.writeAsPerson({ userId: graceId, write });

    await expect(attempt).rejects.toThrow(GithubAuthorizeAgainError);
    await expect(attempt).rejects.toMatchObject({
      statusCode: 403,
      code: 'GITHUB_AUTHORIZE_AGAIN',
      message: 'Authorize the Dash GitHub App again to post as yourself.',
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('asks the person to authorize again when the provider revokes their token during the write', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    subject.flow.revoked.add('access-1');

    const attempt = subject.owned.writeAsPerson({
      userId: adaId,
      write: async (accessToken) =>
        subject.flow.listUserInstallationIds({ accessToken }),
    });

    await expect(attempt).rejects.toThrow(GithubAuthorizeAgainError);
    await expect(attempt).rejects.toMatchObject({
      cause: expect.any(GrantRevokedError),
    });
  });

  it('passes any other failure of the write through unchanged', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    const failure = new Error('GitHub is down');

    await expect(
      subject.owned.writeAsPerson({
        userId: adaId,
        write: vi.fn().mockRejectedValue(failure),
      }),
    ).rejects.toBe(failure);
  });
});

describe('OwnedConnections link', () => {
  it('refuses a provider account another principal already linked', async () => {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    await subject.owned.link({ userId: graceId, code: 'good', redirectUrl });

    await expect(
      subject.owned.link({ userId: adaId, code: 'good', redirectUrl }),
    ).rejects.toThrow(AccountLinkedElsewhereError);
  });
});

describe('OwnedConnections userGrant with a minimum lifetime', () => {
  it('returns a token with that long left', async () => {
    const subject = await OwnedConnectionsSubject.linked();

    await expect(subject.owned.userGrant(patient)).resolves.toMatchObject({
      accessToken: 'access-1',
    });
    expect(subject.flow.refreshed).toEqual([]);
  });

  it('refreshes early a token with less left', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();

    await expect(subject.owned.userGrant(patient)).resolves.toMatchObject({
      accessToken: 'access-2',
    });
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });

  it('keeps a token with exactly that long left', async () => {
    const subject = await OwnedConnectionsSubject.linked();
    OwnedConnectionsSubject.setClock('2026-11-26T19:45:00Z');

    await expect(subject.owned.userGrant(patient)).resolves.toMatchObject({
      accessToken: 'access-1',
    });
  });

  it('returns a token that never expires', async () => {
    const subject = await OwnedConnectionsSubject.linked({
      accessTokenExpiresAt: null,
    });

    await expect(subject.owned.userGrant(patient)).resolves.toMatchObject({
      accessToken: 'access-1',
    });
    expect(subject.flow.refreshed).toEqual([]);
  });
});

describe('OwnedConnections userGrant calls that ask for different minimums', () => {
  it('gives an early-refreshing call that joins an ordinary one a long enough token', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();

    const [short, long] = await Promise.all([
      subject.owned.userGrant(ordinary),
      subject.owned.userGrant(patient),
    ]);

    expect([short?.accessToken, long?.accessToken]).toEqual([
      'access-1',
      'access-2',
    ]);
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });

  it('gives an ordinary call that joins an early-refreshing one the new token', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();

    const [long, short] = await Promise.all([
      subject.owned.userGrant(patient),
      subject.owned.userGrant(ordinary),
    ]);

    expect([long?.accessToken, short?.accessToken]).toEqual([
      'access-2',
      'access-2',
    ]);
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });

  it('spends the refresh token once among several mixed calls', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();

    const grants = await Promise.all(
      [ordinary, patient, ordinary, patient, ordinary].map((props) =>
        subject.owned.userGrant(props),
      ),
    );

    expect(grants[1]?.accessToken).toBe('access-2');
    expect(grants[3]?.accessToken).toBe('access-2');
    expect(subject.flow.refreshed).toEqual(['refresh-1']);
  });
});

describe('OwnedConnections userGrant with no long enough token to be had', () => {
  it('answers null for a refused refresh without costing an ordinary call its valid token', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();
    subject.flow.refusesRefresh = true;

    const [long, short] = await Promise.all([
      subject.owned.userGrant(patient),
      subject.owned.userGrant(ordinary),
    ]);

    expect(long).toBeNull();
    expect(short?.accessToken).toBe('access-1');
  });

  it('passes a failed refresh through without failing an ordinary call', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();
    const failure = new Error('GitHub is down');
    vi.spyOn(subject.flow, 'refreshGrant').mockRejectedValueOnce(failure);

    const [long, short] = await Promise.allSettled([
      subject.owned.userGrant(patient),
      subject.owned.userGrant(ordinary),
    ]);

    expect(long).toEqual({ status: 'rejected', reason: failure });
    expect(short).toMatchObject({ value: { accessToken: 'access-1' } });
  });

  it('answers null when the refreshed token is still too short', async () => {
    const subject = await OwnedConnectionsSubject.endingSoon();
    subject.flow.refreshedGrant = {
      ...subject.flow.refreshedGrant,
      accessTokenExpiresAt: '2026-11-26T20:00:00.000Z',
    };

    await expect(subject.owned.userGrant(patient)).resolves.toBeNull();
    await expect(subject.owned.userGrant(ordinary)).resolves.toMatchObject({
      accessToken: 'access-2',
    });
  });

  it('answers null when there is no refresh token', async () => {
    const subject = await OwnedConnectionsSubject.linked({
      refreshToken: null,
      refreshTokenExpiresAt: null,
    });
    OwnedConnectionsSubject.setClock('2026-11-26T19:50:00Z');

    await expect(subject.owned.userGrant(patient)).resolves.toBeNull();
  });
});
