import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeGuestPullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-guest-pull-details.ts';
import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import { InMemoryTicketLinkRules } from '#src/github-feed/repositories/ticket-link-rules/__tests__/support/in-memory-ticket-link-rules.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { pullDetailsLifetimeMs } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import { CachedPullDetailsReader } from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';

const adaOpens = { userId: 'ada', id: 'PR_1' };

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

class TargetsByWorkspace implements PullDetailsRepository {
  private readonly targets: Record<string, PullRequestTarget | null>;

  constructor(targets: Record<string, PullRequestTarget | null>) {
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

  static readerFor(
    targets: Record<string, PullRequestTarget | null>,
    ticketLinkRules = new InMemoryTicketLinkRules(),
  ) {
    const owned = new FakePullDetails();
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new TargetsByWorkspace(targets),
      ticketLinkRules,
      owned,
      guest,
      guestTokens: {
        open: () =>
          Promise.resolve({
            token: 'token',
            organization: 'acme',
            viewerLogin: 'ada',
          }),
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
      title: 'Fix the badge',
      headSha: 'c0ffee2',
    };
  }

  static guestTarget(): PullRequestTarget {
    return {
      ...Reading.ownedTarget(),
      connectionId: 'guest-connection',
      kind: 'guest',
      installationId: null,
    };
  }
}

describe('CachedPullDetailsReader without a reader for the connection', () => {
  it('does not read an owned pull request when the GitHub App is not configured', async () => {
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.ownedTarget()),
      ticketLinkRules: new InMemoryTicketLinkRules(),
      owned: null,
      guest,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(
      reader.read({ workspaceId: 'ada', ...adaOpens }),
    ).rejects.toThrow(PullRequestUnknownError);
    expect(guest.queries).toEqual([]);
  });

  it('does not read a guest pull request when GitHub offers no guest read', async () => {
    const owned = new FakePullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      ticketLinkRules: new InMemoryTicketLinkRules(),
      owned,
      guest: null,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(
      reader.read({ workspaceId: 'ada', ...adaOpens }),
    ).rejects.toThrow(PullRequestUnknownError);
    expect(owned.queries).toEqual([]);
  });

  it('does not read a guest pull request when there is no guest token vault', async () => {
    const owned = new FakePullDetails();
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      ticketLinkRules: new InMemoryTicketLinkRules(),
      owned,
      guest,
      guestTokens: null,
    });

    await expect(
      reader.read({ workspaceId: 'ada', ...adaOpens }),
    ).rejects.toThrow(PullRequestUnknownError);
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

    await reader.read({ workspaceId: 'ada', ...adaOpens });
    await reader.read({ workspaceId: 'grace', ...adaOpens });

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

    await reader.read({ workspaceId: 'ada', ...adaOpens });
    await reader.read({ workspaceId: 'grace', ...adaOpens });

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

    await reader.read({ workspaceId: 'ada', ...adaOpens });
    await reader.read({ workspaceId: 'grace', ...adaOpens });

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

    const first = await reader.read({ workspaceId: 'ada', ...adaOpens });
    owned.details = { ...owned.details, closingIssues: [] };
    const second = await reader.read({ workspaceId: 'grace', ...adaOpens });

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

    await reader.read({ workspaceId: 'ada', ...adaOpens });
    vi.setSystemTime(start + pullDetailsLifetimeMs - 1);
    await reader.read({ workspaceId: 'ada', ...adaOpens });
    expect(owned.queries).toHaveLength(1);

    vi.setSystemTime(start + pullDetailsLifetimeMs);
    await reader.read({ workspaceId: 'ada', ...adaOpens });
    expect(owned.queries).toHaveLength(2);
  });

  it('answers unknown without a GitHub call for a person failing the ownership check', async () => {
    const { reader, owned, guest } = Reading.readerFor({
      ada: Reading.ownedTarget(),
    });
    await reader.read({ workspaceId: 'ada', ...adaOpens });

    await expect(
      reader.read({ workspaceId: 'mallory', ...adaOpens }),
    ).rejects.toThrow(PullRequestUnknownError);
    expect(owned.queries).toHaveLength(1);
    expect(guest.queries).toEqual([]);
  });
});

const abcRule = {
  prefix: 'ABC-',
  urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
};

const abcLink = {
  key: 'ABC-7',
  url: 'https://example.atlassian.net/browse/ABC-7',
  host: 'example.atlassian.net',
};

describe('CachedPullDetailsReader linking tickets', () => {
  it('links a ticket the title of an owned pull request mentions', async () => {
    const rules = new InMemoryTicketLinkRules();
    await rules.add({ connectionId: 'owned-connection', ...abcRule });
    const { reader } = Reading.readerFor(
      { ada: { ...Reading.ownedTarget(), title: 'feat(ABC-7): badge' } },
      rules,
    );

    const details = await reader.read({ workspaceId: 'ada', ...adaOpens });

    expect(details.ticketLinks).toEqual({
      links: [abcLink],
      hasRules: true,
    });
  });

  it('links a ticket the description of a guest pull request mentions', async () => {
    const rules = new InMemoryTicketLinkRules();
    await rules.add({ connectionId: 'guest-connection', ...abcRule });
    const { reader, guest } = Reading.readerFor(
      { ada: Reading.guestTarget() },
      rules,
    );
    guest.details = {
      ...guest.details,
      description: { body: 'Closes ABC-7', bodyHtml: '<p>Closes ABC-7</p>' },
    };

    const details = await reader.read({ workspaceId: 'ada', ...adaOpens });

    expect(details.ticketLinks.links).toEqual([abcLink]);
  });

  it('applies rules saved after the details were held without reading GitHub again', async () => {
    const rules = new InMemoryTicketLinkRules();
    const { reader, owned } = Reading.readerFor(
      { ada: { ...Reading.ownedTarget(), title: 'ABC-7' } },
      rules,
    );
    const before = await reader.read({ workspaceId: 'ada', ...adaOpens });

    await rules.add({ connectionId: 'owned-connection', ...abcRule });
    const after = await reader.read({ workspaceId: 'ada', ...adaOpens });

    expect(before.ticketLinks).toEqual({ links: [], hasRules: false });
    expect(after.ticketLinks).toEqual({ links: [abcLink], hasRules: true });
    expect(owned.queries).toHaveLength(1);
  });
});

describe('CachedPullDetailsReader keeping ticket rules to their connection', () => {
  it('never applies the rules of another owned connection', async () => {
    const rules = new InMemoryTicketLinkRules();
    await rules.add({
      connectionId: 'other-owned-connection',
      ...abcRule,
    });
    const { reader } = Reading.readerFor(
      { ada: { ...Reading.ownedTarget(), title: 'ABC-7' } },
      rules,
    );

    const details = await reader.read({ workspaceId: 'ada', ...adaOpens });

    expect(details.ticketLinks).toEqual({ links: [], hasRules: false });
  });

  it('never applies the rules of another guest connection', async () => {
    const rules = new InMemoryTicketLinkRules();
    await rules.add({
      connectionId: 'other-guest-connection',
      ...abcRule,
    });
    const { reader } = Reading.readerFor(
      { ada: { ...Reading.guestTarget(), title: 'ABC-7' } },
      rules,
    );

    const details = await reader.read({ workspaceId: 'ada', ...adaOpens });

    expect(details.ticketLinks).toEqual({ links: [], hasRules: false });
  });
});
