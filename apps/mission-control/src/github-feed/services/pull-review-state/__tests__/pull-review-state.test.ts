import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryLinkedAccountRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { FakeGuestTokens } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { FakeInstallationPermissions } from '#src/github-feed/__tests__/support/pull-reviews/fake-installation-permissions.ts';
import { FakeOwnedGrants } from '#src/github-feed/__tests__/support/pull-reviews/fake-owned-grants.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import {
  installationPermissionsLifetimeMs,
  ReadPullReviewState,
} from '#src/github-feed/services/pull-review-state/pull-review-state.ts';

const connectionId = '10000000-0000-4000-8000-000000000009';

class Setup {
  readonly permissions = new FakeInstallationPermissions();
  readonly grants = new FakeOwnedGrants();
  readonly guestTokens = new FakeGuestTokens();
  target: ReviewTarget | null = Setup.owned();

  async reader(
    props: { permissions?: boolean } = {},
  ): Promise<ReadPullReviewState> {
    const linkedAccounts = new InMemoryLinkedAccountRepository();
    await linkedAccounts.save({
      userId: adaId,
      account: {
        provider: 'github',
        externalId: 'id-ada-example',
        url: 'https://github.com/ada-example',
        login: 'ada-example',
        kind: 'user',
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    });
    return new ReadPullReviewState({
      targets: { reviewTargetFor: async () => this.target },
      linkedAccounts,
      guestTokens: this.guestTokens,
      ownedGithub: () => this.grants,
      permissions: props.permissions === false ? null : this.permissions,
    });
  }

  addGuestToken(): void {
    this.guestTokens.tokens.set(connectionId, {
      organization: 'acme-labs',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
  }

  static owned(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
    return {
      connectionId,
      kind: 'owned',
      installationId: '42',
      repository: 'acme-labs/app',
      number: 7,
      title: 'Change 7',
      nodeId: 'PR_7',
      headSha: 'sha7',
      author: 'grace-example',
      state: 'open',
      ...overrides,
    };
  }

  static guest(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
    return Setup.owned({ kind: 'guest', installationId: null, ...overrides });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ReadPullReviewState', () => {
  it('allows every action on an open pull request through an installation that may write', async () => {
    const reader = await new Setup().reader();

    await expect(reader.read({ userId: adaId, id: 'PR_7' })).resolves.toEqual({
      pullRequestId: 'PR_7',
      connectionKind: 'owned',
      postsAs: 'ada-example',
      headSha: 'sha7',
      actions: {
        approve: { allowed: true, reason: null },
        requestChanges: { allowed: true, reason: null },
        comment: { allowed: true, reason: null },
      },
    });
  });

  it('throws for a pull request none of the person’s connections reach', async () => {
    const setup = new Setup();
    setup.target = null;

    await expect(
      (await setup.reader()).read({ userId: adaId, id: 'PR_7' }),
    ).rejects.toBeInstanceOf(PullRequestUnknownError);
  });
});

describe('ReadPullReviewState reasons', () => {
  it('blocks every action on a merged pull request, ahead of any other reason', async () => {
    const setup = new Setup();
    setup.target = Setup.owned({ state: 'merged' });
    setup.grants.grant = null;
    setup.permissions.permissions = { pullRequests: 'read' };

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    for (const action of [
      actions.approve,
      actions.requestChanges,
      actions.comment,
    ]) {
      expect(action.reason?.code).toBe('not-open');
    }
  });

  it('asks the person to authorize again when an owned connection has no grant, ahead of the installation', async () => {
    const setup = new Setup();
    setup.grants.grant = null;
    setup.permissions.permissions = { pullRequests: 'read' };

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(actions.comment).toEqual({
      allowed: false,
      reason: { code: 'authorize-again', message: expect.any(String) },
    });
    expect(setup.permissions.queries).toEqual([]);
  });

  it.each(['none', 'read'] as const)(
    'blocks every action when the installation may only %s pull requests',
    async (pullRequests) => {
      const setup = new Setup();
      setup.permissions.permissions = { pullRequests };

      const { actions } = await (
        await setup.reader()
      ).read({
        userId: adaId,
        id: 'PR_7',
      });

      expect(actions.approve.reason?.code).toBe(
        'installation-missing-permission',
      );
      expect(actions.comment.reason?.message).toContain('acme-labs');
    },
  );
});

describe('ReadPullReviewState on the person’s own pull request', () => {
  it('blocks approving and requesting changes on the person’s own pull request, ignoring case, and leaves commenting', async () => {
    const setup = new Setup();
    setup.target = Setup.owned({ author: 'Ada-Example' });

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(actions.approve.reason?.code).toBe('own-pull-request');
    expect(actions.requestChanges.reason?.code).toBe('own-pull-request');
    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });

  it('puts a missing installation permission ahead of the own pull request reason', async () => {
    const setup = new Setup();
    setup.target = Setup.owned({ author: 'ada-example' });
    setup.permissions.permissions = { pullRequests: 'read' };

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(actions.approve.reason?.code).toBe(
      'installation-missing-permission',
    );
  });
});

describe('ReadPullReviewState installation permissions', () => {
  it('holds installation permissions for five minutes', async () => {
    const setup = new Setup();
    const reader = await setup.reader();

    await reader.read({ userId: adaId, id: 'PR_7' });
    await reader.read({ userId: adaId, id: 'PR_7' });
    expect(setup.permissions.queries).toEqual([{ installationId: '42' }]);

    vi.advanceTimersByTime(installationPermissionsLifetimeMs + 1);
    setup.permissions.permissions = { pullRequests: 'read' };
    const { actions } = await reader.read({ userId: adaId, id: 'PR_7' });

    expect(setup.permissions.queries).toHaveLength(2);
    expect(actions.comment.reason?.code).toBe(
      'installation-missing-permission',
    );
  });

  it('keeps the actions allowed and holds nothing when the permissions can’t be read', async () => {
    const setup = new Setup();
    setup.permissions.failure = new Error('GitHub is down');
    const reader = await setup.reader();

    const { actions } = await reader.read({ userId: adaId, id: 'PR_7' });
    await reader.read({ userId: adaId, id: 'PR_7' });

    expect(actions.approve).toEqual({ allowed: true, reason: null });
    expect(setup.permissions.queries).toHaveLength(2);
  });

  it('keeps the actions allowed when GitHub offers no installation permissions', async () => {
    const { actions } = await (
      await new Setup().reader({ permissions: false })
    ).read({ userId: adaId, id: 'PR_7' });

    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });
});

describe('ReadPullReviewState for guest connections', () => {
  it('allows the actions of a guest connection whose token is not known to lack the permission', async () => {
    const setup = new Setup();
    setup.target = Setup.guest();
    setup.addGuestToken();

    await expect(
      (await setup.reader()).read({ userId: adaId, id: 'PR_7' }),
    ).resolves.toMatchObject({
      connectionKind: 'guest',
      postsAs: 'ada-example',
      actions: { approve: { allowed: true, reason: null } },
    });
    expect(setup.permissions.queries).toEqual([]);
  });

  it('blocks every action of a guest connection whose token is known to lack the permission', async () => {
    const setup = new Setup();
    setup.target = Setup.guest();
    setup.addGuestToken();
    setup.guestTokens.reviewAccesses.set(connectionId, 'missing');

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(actions.comment.reason?.code).toBe('guest-token-missing-permission');
    expect(actions.comment.reason?.message).toContain('Pull requests');
  });

  it('blocks every action of a guest connection the vault no longer has', async () => {
    const setup = new Setup();
    setup.target = Setup.guest();

    const state = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(state.postsAs).toBeNull();
    expect(state.actions.comment.reason?.code).toBe('guest-token-unreadable');
  });

  it('blocks approving the guest viewer’s own pull request', async () => {
    const setup = new Setup();
    setup.target = Setup.guest({ author: 'ada-example' });
    setup.addGuestToken();

    const { actions } = await (
      await setup.reader()
    ).read({
      userId: adaId,
      id: 'PR_7',
    });

    expect(actions.approve.reason?.code).toBe('own-pull-request');
    expect(actions.comment.allowed).toBe(true);
  });
});
