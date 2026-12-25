import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  connectionId,
  reviewHeadSha,
  PullReviewStateSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import {
  installationPermissionsLifetimeMs,
  ReadPullReviewState,
} from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

const adaAsks = {
  workspaceId: foundingWorkspaceId,
  userId: adaId,
  id: 'PR_7',
};

describe('ReadPullReviewState', () => {
  it('allows every action on an open pull request through an installation that may write', async () => {
    const reader = await new PullReviewStateSetup().reader();

    await expect(reader.read(adaAsks)).resolves.toEqual({
      pullRequestId: 'PR_7',
      connectionKind: 'owned',
      postsAs: 'ada-example',
      headSha: reviewHeadSha,
      actions: {
        approve: { allowed: true, reason: null },
        requestChanges: { allowed: true, reason: null },
        comment: { allowed: true, reason: null },
      },
    });
  });

  it('throws for a pull request none of the person’s connections reach', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = null;

    await expect((await setup.reader()).read(adaAsks)).rejects.toBeInstanceOf(
      PullRequestUnknownError,
    );
  });
});

describe('ReadPullReviewState reasons', () => {
  it.each([
    ['a linked login', 'ada-example'],
    ['no linked login', null],
  ])(
    'blocks a merged pull request as not open first, with %s',
    async (_name, linkedLogin) => {
      const setup = new PullReviewStateSetup();
      setup.target = PullReviewStateSetup.owned({ state: 'merged' });
      setup.grants.grant = null;
      setup.permissions.grantPullRequests('read');

      const { actions } = await (
        await setup.reader({ linkedLogin })
      ).read(adaAsks);

      for (const action of Object.values(actions)) {
        expect(action.reason?.code).toBe('not-open');
      }
    },
  );

  it('asks the person to authorize again when an owned connection has no grant, ahead of the installation', async () => {
    const setup = new PullReviewStateSetup();
    setup.grants.grant = null;
    setup.permissions.grantPullRequests('read');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.comment).toEqual({
      allowed: false,
      reason: { code: 'authorize-again', message: expect.any(String) },
    });
    expect(setup.permissions.queries).toEqual([]);
  });

  it.each([
    ['github-login-not-linked', null, PullReviewStateSetup.owned()],
    ['guest-token-login-mismatch', 'ada-work', PullReviewStateSetup.guest()],
  ])('refuses all three actions for %s', async (code, linkedLogin, target) => {
    const setup = new PullReviewStateSetup();
    setup.target = target;
    setup.addGuestToken();

    const state = await (await setup.reader({ linkedLogin })).read(adaAsks);

    expect(state.postsAs).toBeNull();
    expect(
      Object.values(state.actions).map(({ reason }) => reason?.code),
    ).toEqual([code, code, code]);
  });

  it.each(['none', 'read'] as const)(
    'blocks every action when the installation may only %s pull requests',
    async (pullRequests) => {
      const setup = new PullReviewStateSetup();
      setup.permissions.grantPullRequests(pullRequests);

      const { actions } = await (await setup.reader()).read(adaAsks);

      expect(actions.approve.reason?.code).toBe(
        'installation-missing-permission',
      );
      expect(actions.comment.reason?.message).toContain('acme-labs');
    },
  );
});

describe('ReadPullReviewState when the grant can’t be read', () => {
  it('keeps the actions allowed when the grant lookup rejects and the installation may write', async () => {
    const setup = new PullReviewStateSetup();
    setup.grants.failure = new Error('store is down');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.approve).toEqual({ allowed: true, reason: null });
    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });

  it('still checks the installation when the grant lookup rejects', async () => {
    const setup = new PullReviewStateSetup();
    setup.grants.failure = new Error('store is down');
    setup.permissions.grantPullRequests('read');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.comment.reason?.code).toBe(
      'installation-missing-permission',
    );
  });

  it('keeps the actions allowed when GitHub owned connections are not there yet', async () => {
    const setup = new PullReviewStateSetup();
    const reader = new ReadPullReviewState({
      targets: { reviewTargetFor: async () => setup.target },
      linkedAccounts: LinkedGithubAccounts.of({ [adaId]: 'ada-example' }),
      guestTokens: null,
      ownedGithub: () => undefined,
      permissions: setup.permissions,
    });

    const { actions } = await reader.read(adaAsks);

    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });
});

describe('ReadPullReviewState on the person’s own pull request', () => {
  it('blocks approving and requesting changes on the person’s own pull request, ignoring case, and leaves commenting', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.owned({ author: 'Ada-Example' });

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.approve.reason?.code).toBe('own-pull-request');
    expect(actions.requestChanges.reason?.code).toBe('own-pull-request');
    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });

  it('puts a missing installation permission ahead of the own pull request reason', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.owned({ author: 'ada-example' });
    setup.permissions.grantPullRequests('read');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.approve.reason?.code).toBe(
      'installation-missing-permission',
    );
  });
});

describe('ReadPullReviewState installation permissions', () => {
  it('holds installation permissions for five minutes', async () => {
    const setup = new PullReviewStateSetup();
    const reader = await setup.reader();

    await reader.read(adaAsks);
    await reader.read(adaAsks);
    expect(setup.permissions.queries).toEqual([{ installationId: '42' }]);

    vi.advanceTimersByTime(installationPermissionsLifetimeMs + 1);
    setup.permissions.grantPullRequests('read');
    const { actions } = await reader.read(adaAsks);

    expect(setup.permissions.queries).toHaveLength(2);
    expect(actions.comment.reason?.code).toBe(
      'installation-missing-permission',
    );
  });

  it('holds nothing from a read that was pending when the permissions were forgotten', async () => {
    const setup = new PullReviewStateSetup();
    setup.permissions.grantPullRequests('read');
    const release = setup.permissions.hold();
    const reader = await setup.reader();

    const pending = reader.read(adaAsks);
    await vi.waitFor(() => expect(setup.permissions.queries).toHaveLength(1));
    reader.forgetPermissions({ installationId: '42' });
    setup.permissions.grantPullRequests('write');
    release();
    await pending;
    const { actions } = await reader.read(adaAsks);

    expect(setup.permissions.queries).toHaveLength(2);
    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });

  it('keeps the actions allowed and holds nothing when the permissions can’t be read', async () => {
    const setup = new PullReviewStateSetup();
    setup.permissions.failure = new Error('GitHub is down');
    const reader = await setup.reader();

    const { actions } = await reader.read(adaAsks);
    await reader.read(adaAsks);

    expect(actions.approve).toEqual({ allowed: true, reason: null });
    expect(setup.permissions.queries).toHaveLength(2);
  });

  it('keeps the actions allowed when GitHub offers no installation permissions', async () => {
    const { actions } = await (
      await new PullReviewStateSetup().reader({ permissions: false })
    ).read(adaAsks);

    expect(actions.comment).toEqual({ allowed: true, reason: null });
  });
});

describe('ReadPullReviewState for guest connections', () => {
  it('allows a guest token not known to lack the permission, matching its login in any case', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.addGuestToken();

    const reader = await setup.reader({ linkedLogin: 'Ada-Example' });

    await expect(reader.read(adaAsks)).resolves.toMatchObject({
      connectionKind: 'guest',
      postsAs: 'ada-example',
      actions: { approve: { allowed: true, reason: null } },
    });
    expect(setup.permissions.queries).toEqual([]);
  });

  it('blocks every action of a guest connection whose token is known to lack the permission', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.addGuestToken();
    setup.guestTokens.reviewAccesses.set(connectionId, 'missing');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.comment.reason?.code).toBe('guest-token-missing-permission');
    expect(actions.comment.reason?.message).toBe(
      "Your guest token for acme-labs can't post reviews. Check it has the repo scope and is authorized for acme-labs single sign-on, then remove it in Settings and add it again.",
    );
  });

  it('blocks every action of a guest connection the vault no longer has', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();

    const state = await (await setup.reader()).read(adaAsks);

    expect(state.postsAs).toBeNull();
    for (const action of Object.values(state.actions)) {
      expect(action.reason?.code).toBe('guest-token-unreadable');
    }
  });
});

describe('ReadPullReviewState for guest tokens that can’t be used', () => {
  it('blocks every action of a stored guest token that no longer opens, though its review access is known', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.guestTokens.unopenable.add(connectionId);
    setup.guestTokens.reviewAccesses.set(connectionId, 'granted');

    const state = await (await setup.reader()).read(adaAsks);

    expect(state.postsAs).toBeNull();
    for (const action of Object.values(state.actions)) {
      expect(action.reason?.code).toBe('guest-token-unreadable');
    }
  });

  it('allows the actions of a guest token that opens with unknown review access', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.addGuestToken();
    setup.guestTokens.reviewAccesses.set(connectionId, 'unknown');

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.approve).toEqual({ allowed: true, reason: null });
  });

  it('blocks approving the guest viewer’s own pull request', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest({ author: 'ada-example' });
    setup.addGuestToken();

    const { actions } = await (await setup.reader()).read(adaAsks);

    expect(actions.approve.reason?.code).toBe('own-pull-request');
    expect(actions.comment.allowed).toBe(true);
  });
});

describe('ReadPullReviewState for another person’s guest token', () => {
  it.each([
    ['an open', 'open', 'guest-token-not-yours'],
    ['a closed', 'closed', 'not-open'],
  ] as const)(
    'blocks every action on %s pull request without opening the token',
    async (_name, state, code) => {
      const setup = new PullReviewStateSetup();
      setup.target = PullReviewStateSetup.guest({
        connectedBy: graceId,
        state,
      });
      setup.addGuestToken();
      const open = vi.spyOn(setup.guestTokens, 'open');
      const reader = await setup.reader();

      const answer = await reader.read(adaAsks);

      expect(answer.postsAs).toBeNull();
      expect(
        Object.values(answer.actions).map(({ reason }) => reason?.code),
      ).toEqual([code, code, code]);
      expect(open).not.toHaveBeenCalled();
    },
  );
});
