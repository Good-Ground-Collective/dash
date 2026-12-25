import { describe, expect, it, vi } from 'vitest';

import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import { InMemoryTicketLinkRules } from '#src/github-feed/repositories/ticket-link-rules/__tests__/support/in-memory-ticket-link-rules.ts';
import { CachedPullDetailsReader } from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';
import {
  maxCachedPulls,
  PullDetailsCache,
} from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';

/** An owned reader whose answers wait for `release`. */
class HeldReads extends FakePullDetails {
  readonly gate = Promise.withResolvers<void>();

  override async read(
    query: Parameters<FakePullDetails['read']>[0],
  ): ReturnType<FakePullDetails['read']> {
    const details = await super.read(query);
    await this.gate.promise;
    return details;
  }
}

class Held {
  static key(index: number) {
    return { credential: 'credential', id: `pull-${String(index)}` };
  }

  static write(cache: PullDetailsCache, index: number): void {
    cache.set({
      ...Held.key(index),
      details: FakePullDetails.details(),
      startedAt: cache.startRead(),
    });
  }
}

describe('PullDetailsCache entry cap', () => {
  it('drops the oldest entry once more than the cap are held', () => {
    const cache = new PullDetailsCache();
    for (let index = 0; index <= maxCachedPulls; index += 1) {
      Held.write(cache, index);
    }

    expect(cache.get(Held.key(0))).toBeNull();
    expect(cache.get(Held.key(maxCachedPulls))).not.toBeNull();
  });

  it('keeps an entry that was written again ahead of newer ones', () => {
    const cache = new PullDetailsCache();
    for (let index = 0; index < maxCachedPulls; index += 1) {
      Held.write(cache, index);
    }
    Held.write(cache, 0);
    Held.write(cache, maxCachedPulls);

    expect(cache.get(Held.key(1))).toBeNull();
    expect(cache.get(Held.key(0))).not.toBeNull();
  });
});

describe('PullDetailsCache forget', () => {
  it('drops a pull request under every credential and keeps the others', () => {
    const cache = new PullDetailsCache();
    const details = FakePullDetails.details();
    cache.set({
      credential: 'one',
      id: 'pull-a',
      details,
      startedAt: cache.startRead(),
    });
    cache.set({
      credential: 'two',
      id: 'pull-a',
      details,
      startedAt: cache.startRead(),
    });
    cache.set({
      credential: 'one',
      id: 'pull-b',
      details,
      startedAt: cache.startRead(),
    });

    cache.forget({ id: 'pull-a' });

    expect(cache.get({ credential: 'one', id: 'pull-a' })).toBeNull();
    expect(cache.get({ credential: 'two', id: 'pull-a' })).toBeNull();
    expect(cache.get({ credential: 'one', id: 'pull-b' })).not.toBeNull();
  });

  it('forgets a pull request that is not held without failing', () => {
    expect(() => {
      new PullDetailsCache().forget({ id: 'pull-a' });
    }).not.toThrow();
  });
});

describe('PullDetailsCache writes from reads that began before a forget', () => {
  const key = { credential: 'credential', id: 'pull-a' };

  it('does not hold details from a read that started before the forget', () => {
    const cache = new PullDetailsCache();
    const startedAt = cache.startRead();

    cache.forget({ id: key.id });
    cache.set({ ...key, details: FakePullDetails.details(), startedAt });

    expect(cache.get(key)).toBeNull();
  });

  it('holds details from a read that started after the forget', () => {
    const cache = new PullDetailsCache();
    cache.forget({ id: key.id });

    cache.set({
      ...key,
      details: FakePullDetails.details(),
      startedAt: cache.startRead(),
    });

    expect(cache.get(key)).not.toBeNull();
  });

  it('still holds details from a read that began before a forget of another pull request', () => {
    const cache = new PullDetailsCache();
    const startedAt = cache.startRead();

    cache.forget({ id: 'pull-b' });
    cache.set({ ...key, details: FakePullDetails.details(), startedAt });

    expect(cache.get(key)).not.toBeNull();
  });
});

describe('PullDetailsCache writes after a forget is pruned', () => {
  const key = { credential: 'credential', id: 'pull-a' };

  function forgetOthers(cache: PullDetailsCache): void {
    for (let index = 0; index < maxCachedPulls; index += 1) {
      cache.forget({ id: `other-${String(index)}` });
    }
  }

  it('does not hold details from a read that started before a pruned forget', () => {
    const cache = new PullDetailsCache();
    const startedAt = cache.startRead();
    cache.forget({ id: key.id });
    forgetOthers(cache);

    cache.set({ ...key, details: FakePullDetails.details(), startedAt });

    expect(cache.get(key)).toBeNull();
  });

  it('holds details from a read that started after the pruned forgets', () => {
    const cache = new PullDetailsCache();
    cache.forget({ id: key.id });
    forgetOthers(cache);

    cache.set({
      ...key,
      details: FakePullDetails.details(),
      startedAt: cache.startRead(),
    });

    expect(cache.get(key)).not.toBeNull();
  });
});

describe('CachedPullDetailsReader forgetting during a read', () => {
  it('reads GitHub again after a forget while the first read was in flight', async () => {
    const cache = new PullDetailsCache();
    const owned = new HeldReads();
    const reader = new CachedPullDetailsReader({
      targets: {
        pullRequestFor: () =>
          Promise.resolve({
            connectionId: 'owned-connection',
            kind: 'owned',
            installationId: '42',
            repository: 'acme/app',
            number: 1,
            title: 'Fix the badge',
            headSha: 'c0ffee2',
          }),
      },
      ticketLinkRules: new InMemoryTicketLinkRules(),
      owned,
      guest: null,
      guestTokens: null,
      cache,
    });

    const inFlight = reader.read({
      workspaceId: 'adasWorkspace',
      userId: 'ada',
      id: 'PR_1',
    });
    await vi.waitFor(() => {
      expect(owned.queries).toHaveLength(1);
    });
    cache.forget({ id: 'PR_1' });
    owned.gate.resolve();
    await inFlight;
    await reader.read({
      workspaceId: 'adasWorkspace',
      userId: 'ada',
      id: 'PR_1',
    });

    expect(owned.queries).toHaveLength(2);
  });
});
