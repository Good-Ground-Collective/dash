import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  lookupTimeoutMilliseconds,
  PublishedHarnessReleaseLookup,
} from '#src/benches/services/harness-latest-versions/published-harness-release-lookup.ts';

/** `fetch` stood in for, so tests never reach npm or GitHub. */
class StubbedFetch {
  static answering(props: {
    body: Record<string, string | boolean>;
    ok?: boolean;
  }): ReturnType<typeof vi.fn> {
    const stub = vi.fn(async () => ({
      ok: props.ok ?? true,
      json: async () => props.body,
    }));
    vi.stubGlobal('fetch', stub);
    return stub;
  }

  /** A publisher that never answers, so the request ends only when its signal aborts. */
  static hanging(): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => {
              reject(init.signal.reason);
            });
          }),
      ),
    );
  }

  static failing(): void {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  }
}

/** The web client's `timeoutMs` default in `apps/web/src/lib/api/benches/harness-updates.ts`. */
const webTimeoutMilliseconds = 5000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PublishedHarnessReleaseLookup', () => {
  it('reads an npm package’s latest version from the registry', async () => {
    const stub = StubbedFetch.answering({ body: { version: '2.2.0' } });

    const latest = await new PublishedHarnessReleaseLookup().latest({
      kind: 'npm',
      packageName: '@anthropic-ai/claude-code',
    });

    expect(latest).toBe('2.2.0');
    expect(stub.mock.calls[0]?.[0]).toBe(
      'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
    );
  });

  it('reads the version out of a GitHub release tag', async () => {
    const stub = StubbedFetch.answering({ body: { tag_name: 'v1.4.3' } });

    const latest = await new PublishedHarnessReleaseLookup().latest({
      kind: 'github',
      repository: 'sst/opencode',
    });

    expect(latest).toBe('1.4.3');
    expect(stub.mock.calls[0]?.[0]).toBe(
      'https://api.github.com/repos/sst/opencode/releases/latest',
    );
  });
});

describe('PublishedHarnessReleaseLookup when the publisher does not help', () => {
  const publication = { kind: 'npm', packageName: 'x' } as const;

  it('answers null when the publisher refuses', async () => {
    StubbedFetch.answering({ body: { message: 'Not found' }, ok: false });

    await expect(
      new PublishedHarnessReleaseLookup().latest(publication),
    ).resolves.toBeNull();
  });

  it('answers null when the publisher answers something else', async () => {
    StubbedFetch.answering({ body: { unexpected: true } });

    await expect(
      new PublishedHarnessReleaseLookup().latest(publication),
    ).resolves.toBeNull();
  });

  it('answers null when the publisher is unreachable', async () => {
    StubbedFetch.failing();

    await expect(
      new PublishedHarnessReleaseLookup().latest(publication),
    ).resolves.toBeNull();
  });

  it('gives up on a slow publisher well inside the web client’s budget, answering null', async () => {
    vi.useFakeTimers();
    StubbedFetch.hanging();

    const answer = new PublishedHarnessReleaseLookup().latest(publication);
    await vi.advanceTimersByTimeAsync(lookupTimeoutMilliseconds);

    await expect(answer).resolves.toBeNull();
    expect(lookupTimeoutMilliseconds).toBeLessThanOrEqual(
      webTimeoutMilliseconds - 2000,
    );
  });
});
