import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HarnessPublication } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import { CachedHarnessLatestVersions } from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';
import type { HarnessReleaseLookup } from '#src/benches/services/harness-latest-versions/harness-release-lookup.ts';

class CountingHarnessReleaseLookup implements HarnessReleaseLookup {
  readonly asked: HarnessPublication[] = [];
  answer: string | null = '3.0.0';

  async latest(publication: HarnessPublication): Promise<string | null> {
    this.asked.push(publication);
    return this.answer;
  }
}

let lookup: CountingHarnessReleaseLookup;
let versions: CachedHarnessLatestVersions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  lookup = new CountingHarnessReleaseLookup();
  versions = new CachedHarnessLatestVersions({ lookup });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CachedHarnessLatestVersions', () => {
  it('answers each tracked harness’s release and asks the publisher again only after an hour', async () => {
    const first = await versions.latest();
    const asked = lookup.asked.length;

    vi.setSystemTime(new Date('2026-11-30T12:59:00.000Z'));
    await versions.latest();
    const withinTheHour = lookup.asked.length;

    vi.setSystemTime(new Date('2026-11-30T13:00:01.000Z'));
    await versions.latest();

    expect(first['claude-code']).toBe('3.0.0');
    expect(withinTheHour).toBe(asked);
    expect(lookup.asked.length).toBe(asked * 2);
  });

  it('leaves out a harness whose publisher did not answer, and asks again after a minute', async () => {
    lookup.answer = null;
    const unanswered = await versions.latest();
    const asked = lookup.asked.length;

    lookup.answer = '3.1.0';
    vi.setSystemTime(new Date('2026-11-30T12:01:01.000Z'));
    const recovered = await versions.latest();

    expect(unanswered).toEqual({});
    expect(recovered['claude-code']).toBe('3.1.0');
    expect(lookup.asked.length).toBe(asked * 2);
  });
});
