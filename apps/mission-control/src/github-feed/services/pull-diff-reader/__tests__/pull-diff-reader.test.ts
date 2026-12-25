import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { FakeGuestPullDiff } from '#src/github-feed/__tests__/support/pull-diff/fake-guest-pull-diff.ts';
import { FakePullDiff } from '#src/github-feed/__tests__/support/pull-diff/fake-pull-diff.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { RegistryPullDiffReader } from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';

const ownedTarget: PullRequestTarget = {
  connectionId: 'owned-connection',
  kind: 'owned',
  installationId: '42',
  repository: 'acme-labs/storefront',
  number: 7,
  title: 'Fix the badge',
  headSha: 'c0ffee2',
};

const guestTarget: PullRequestTarget = {
  ...ownedTarget,
  connectionId: 'guest-connection',
  kind: 'guest',
  installationId: null,
};

class TargetsByWorkspace implements PullDetailsRepository {
  private readonly targets: Record<string, PullRequestTarget>;

  constructor(targets: Record<string, PullRequestTarget>) {
    this.targets = targets;
  }

  async pullRequestFor(props: {
    workspaceId: string;
  }): Promise<PullRequestTarget | null> {
    await Promise.resolve();
    return this.targets[props.workspaceId] ?? null;
  }
}

class Reading {
  static read(reader: RegistryPullDiffReader, workspaceId: string) {
    return reader.read({
      workspaceId,
      userId: 'ada',
      nodeId: 'PR_7',
      maxBytes: 5000,
    });
  }

  static readerFor(props: { openedToken?: string | null } = {}) {
    const owned = new FakePullDiff();
    const guest = new FakeGuestPullDiff();
    const token = props.openedToken === undefined ? 'token' : props.openedToken;
    const reader = new RegistryPullDiffReader({
      targets: new TargetsByWorkspace({
        adasWorkspace: ownedTarget,
        gracesWorkspace: guestTarget,
      }),
      owned,
      guest,
      guestTokens: {
        open: () =>
          Promise.resolve(
            token === null
              ? null
              : { token, organization: 'acme-labs', viewerLogin: 'grace' },
          ),
      },
    });
    return { reader, owned, guest };
  }
}

describe('RegistryPullDiffReader choosing a connection', () => {
  it('reads an owned pull request through the App and hands back the head it was read at', async () => {
    const { reader, owned, guest } = Reading.readerFor();

    const result = await Reading.read(reader, 'adasWorkspace');

    expect(result.target.headSha).toBe('c0ffee2');
    expect(result.diff).toEqual(owned.diff);
    expect(owned.queries).toEqual([
      {
        installationId: '42',
        repository: 'acme-labs/storefront',
        number: 7,
        maxBytes: 5000,
      },
    ]);
    expect(guest.queries).toEqual([]);
  });

  it('hands back the head the provider reports, not the stored one', async () => {
    const { reader, owned } = Reading.readerFor();
    owned.diff = { ...owned.diff, headSha: 'beef1234' };

    const result = await Reading.read(reader, 'adasWorkspace');

    expect(result.target.headSha).toBe('c0ffee2');
    expect(result.diff.headSha).toBe('beef1234');
  });

  it('reads a guest pull request with the person’s token', async () => {
    const { reader, owned, guest } = Reading.readerFor();

    await Reading.read(reader, 'gracesWorkspace');

    expect(guest.queries).toEqual([
      {
        connectionId: 'guest-connection',
        token: 'token',
        repository: 'acme-labs/storefront',
        number: 7,
        maxBytes: 5000,
      },
    ]);
    expect(owned.queries).toEqual([]);
  });

  it('does not read a pull request outside the person’s connections', async () => {
    const { reader, owned, guest } = Reading.readerFor();

    await expect(Reading.read(reader, 'mallorysWorkspace')).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(owned.queries).toEqual([]);
    expect(guest.queries).toEqual([]);
  });
});

describe('RegistryPullDiffReader without a reader for the connection', () => {
  it('does not read an owned pull request when the GitHub App is not configured', async () => {
    const guest = new FakeGuestPullDiff();
    const reader = new RegistryPullDiffReader({
      targets: new TargetsByWorkspace({ adasWorkspace: ownedTarget }),
      owned: null,
      guest,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(Reading.read(reader, 'adasWorkspace')).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(guest.queries).toEqual([]);
  });

  it('does not read a guest pull request without a guest reader or token vault', async () => {
    const withoutReader = new RegistryPullDiffReader({
      targets: new TargetsByWorkspace({ gracesWorkspace: guestTarget }),
      owned: new FakePullDiff(),
      guest: null,
      guestTokens: { open: () => Promise.resolve(null) },
    });
    const withoutVault = new RegistryPullDiffReader({
      targets: new TargetsByWorkspace({ gracesWorkspace: guestTarget }),
      owned: new FakePullDiff(),
      guest: new FakeGuestPullDiff(),
      guestTokens: null,
    });

    await expect(
      Reading.read(withoutReader, 'gracesWorkspace'),
    ).rejects.toThrow(PullRequestUnknownError);
    await expect(Reading.read(withoutVault, 'gracesWorkspace')).rejects.toThrow(
      PullRequestUnknownError,
    );
  });
});

describe('RegistryPullDiffReader refusals', () => {
  it('asks for the token to be added again when a guest token can’t be opened', async () => {
    const { reader, guest } = Reading.readerFor({ openedToken: null });

    await expect(Reading.read(reader, 'gracesWorkspace')).rejects.toThrow(
      PullRequestGuestTokenUnreadableError,
    );
    expect(guest.queries).toEqual([]);
  });

  it.each([
    {
      name: 'a missing pull request',
      failure: new ProviderNotFoundError({
        repository: 'acme-labs/storefront',
        number: 7,
      }),
      error: PullRequestUnknownError,
    },
    {
      name: 'a refused permission',
      failure: new ProviderForbiddenError({
        repository: 'acme-labs/storefront',
      }),
      error: PullRequestForbiddenError,
    },
    {
      name: 'rate limiting',
      failure: new ProviderRateLimitedError({
        repository: 'acme-labs/storefront',
        resetAt: new Date('2026-12-01T10:00:00Z'),
      }),
      error: PullRequestRateLimitedError,
    },
  ])('answers $name from the App as $error.name', async (refusal) => {
    const { reader, owned } = Reading.readerFor();
    owned.failure = refusal.failure;

    await expect(Reading.read(reader, 'adasWorkspace')).rejects.toThrow(
      refusal.error,
    );
  });
});

describe('RegistryPullDiffReader guest refusals', () => {
  it.each([
    {
      name: 'a rejected token',
      failure: new GuestTokenRejectedError({ provider: 'github' }),
      error: PullRequestGuestTokenRejectedError,
    },
    {
      name: 'an unavailable GitHub',
      failure: new GuestTokenUnavailableError({ provider: 'github' }),
      error: PullRequestUnavailableError,
    },
    {
      name: 'guest rate limiting',
      failure: new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date('2026-12-01T10:00:00Z'),
      }),
      error: PullRequestRateLimitedError,
    },
    {
      name: 'a refused permission',
      failure: new ProviderForbiddenError({
        repository: 'acme-labs/storefront',
      }),
      error: PullRequestForbiddenError,
    },
  ])('answers $name from a guest read as $error.name', async (refusal) => {
    const { reader, guest } = Reading.readerFor();
    guest.failure = refusal.failure;

    await expect(Reading.read(reader, 'gracesWorkspace')).rejects.toThrow(
      refusal.error,
    );
  });
});
