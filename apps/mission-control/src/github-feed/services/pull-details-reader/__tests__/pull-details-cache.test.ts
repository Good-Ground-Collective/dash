import { describe, expect, it } from 'vitest';

import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import {
  maxCachedPulls,
  PullDetailsCache,
} from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';

class Held {
  static key(index: number) {
    return { credential: 'credential', id: `pull-${String(index)}` };
  }

  static write(cache: PullDetailsCache, index: number): void {
    cache.set({ ...Held.key(index), details: FakePullDetails.details() });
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
    cache.set({ credential: 'one', id: 'pull-a', details });
    cache.set({ credential: 'two', id: 'pull-a', details });
    cache.set({ credential: 'one', id: 'pull-b', details });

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
