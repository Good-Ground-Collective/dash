import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeGuestPullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-guest-pull-details.ts';
import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { pullDetailsLifetimeMs } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import { CachedPullDetailsReader } from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';

class FixedTarget implements PullDetailsRepository {
  private readonly target: PullRequestTarget;

  constructor(target: PullRequestTarget) {
    this.target = target;
  }

  async pullRequestFor(): Promise<PullRequestTarget | null> {
    await Promise.resolve();
    return this.target;
  }
}

class TargetsByUser implements PullDetailsRepository {
  private readonly targets: Record<string, PullRequestTarget | null>;

  constructor(targets: Record<string, PullRequestTarget | null>) {
    this.targets = targets;
  }

  async pullRequestFor(props: {
    connectedBy: string;
  }): Promise<PullRequestTarget | null> {
    await Promise.resolve();
    return this.targets[props.connectedBy] ?? null;
  }
}

class Reading {
  static otherInstallation(): PullRequestTarget {
    return {
      ...Reading.ownedTarget(),
      connectionId: 'other-owned-connection',
      installationId: '43',
    };
  }

  static otherGuest(): PullRequestTarget {
    return {
      ...Reading.guestTarget(),
      connectionId: 'other-guest-connection',
    };
  }

  static readerFor(targets: Record<string, PullRequestTarget | null>) {
    const owned = new FakePullDetails();
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new TargetsByUser(targets),
      owned,
      guest,
      guestTokens: {
        open: () => Promise.resolve({ token: 'token', organization: 'acme' }),
      },
    });
    return { reader, owned, guest };
  }

  static ownedTarget(): PullRequestTarget {
    return {
      connectionId: 'owned-connection',
      kind: 'owned',
      installationId: '42',
      repository: 'acme/app',
      number: 1,
    };
  }

  static guestTarget(): PullRequestTarget {
    return {
      connectionId: 'guest-connection',
      kind: 'guest',
      installationId: null,
      repository: 'acme/app',
      number: 1,
    };
  }
}

describe('CachedPullDetailsReader without a reader for the connection', () => {
  it('does not read an owned pull request when the GitHub App is not configured', async () => {
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.ownedTarget()),
      owned: null,
      guest,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(guest.queries).toEqual([]);
  });

  it('does not read a guest pull request when GitHub offers no guest read', async () => {
    const owned = new FakePullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      owned,
      guest: null,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(owned.queries).toEqual([]);
  });

  it('does not read a guest pull request when there is no guest token vault', async () => {
    const owned = new FakePullDetails();
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      owned,
      guest,
      guestTokens: null,
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(owned.queries).toEqual([]);
    expect(guest.queries).toEqual([]);
  });
});

describe('CachedPullDetailsReader holding details per credential', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads again for a different installation', async () => {
    const { reader, owned } = Reading.readerFor({
      ada: Reading.ownedTarget(),
      grace: Reading.otherInstallation(),
    });

    await reader.read({ userId: 'ada', id: 'PR_1' });
    await reader.read({ userId: 'grace', id: 'PR_1' });

    expect(owned.queries.map((query) => query.installationId)).toEqual([
      '42',
      '43',
    ]);
  });

  it('reads again for a guest connection after an installation', async () => {
    const { reader, owned, guest } = Reading.readerFor({
      ada: Reading.ownedTarget(),
      grace: Reading.guestTarget(),
    });

    await reader.read({ userId: 'ada', id: 'PR_1' });
    await reader.read({ userId: 'grace', id: 'PR_1' });

    expect(owned.queries).toHaveLength(1);
    expect(guest.queries.map((query) => query.connectionId)).toEqual([
      'guest-connection',
    ]);
  });

  it('reads again for a different guest connection', async () => {
    const { reader, guest } = Reading.readerFor({
      ada: Reading.guestTarget(),
      grace: Reading.otherGuest(),
    });

    await reader.read({ userId: 'ada', id: 'PR_1' });
    await reader.read({ userId: 'grace', id: 'PR_1' });

    expect(guest.queries.map((query) => query.connectionId)).toEqual([
      'guest-connection',
      'other-guest-connection',
    ]);
  });

  it('does not hand one credential the details another read', async () => {
    const { reader, owned } = Reading.readerFor({
      ada: Reading.ownedTarget(),
      grace: Reading.otherInstallation(),
    });
    owned.details = FakePullDetails.details();

    const first = await reader.read({ userId: 'ada', id: 'PR_1' });
    owned.details = { ...owned.details, closingIssues: [] };
    const second = await reader.read({ userId: 'grace', id: 'PR_1' });

    expect(second.closingIssues).toEqual([]);
    expect(first.closingIssues).not.toEqual([]);
  });
});

describe('CachedPullDetailsReader serving held details', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('serves the same credential from the cache until the lifetime ends', async () => {
    const { reader, owned } = Reading.readerFor({ ada: Reading.ownedTarget() });
    const start = Date.now();

    await reader.read({ userId: 'ada', id: 'PR_1' });
    vi.setSystemTime(start + pullDetailsLifetimeMs - 1);
    await reader.read({ userId: 'ada', id: 'PR_1' });
    expect(owned.queries).toHaveLength(1);

    vi.setSystemTime(start + pullDetailsLifetimeMs);
    await reader.read({ userId: 'ada', id: 'PR_1' });
    expect(owned.queries).toHaveLength(2);
  });

  it('answers unknown without a GitHub call for a person failing the ownership check', async () => {
    const { reader, owned, guest } = Reading.readerFor({
      ada: Reading.ownedTarget(),
    });
    await reader.read({ userId: 'ada', id: 'PR_1' });

    await expect(
      reader.read({ userId: 'mallory', id: 'PR_1' }),
    ).rejects.toThrow(PullRequestUnknownError);
    expect(owned.queries).toHaveLength(1);
    expect(guest.queries).toEqual([]);
  });
});
