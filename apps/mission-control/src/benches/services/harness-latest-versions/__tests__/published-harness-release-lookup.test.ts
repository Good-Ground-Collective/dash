import { ZodError } from 'zod';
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

  /** Answers each request with the next page in turn, as GitHub's release list does, `link` being the page's Link header. */
  static pages(
    pages: { body: unknown; link?: string }[],
  ): ReturnType<typeof vi.fn> {
    const stub = vi.fn();
    for (const page of pages) {
      stub.mockResolvedValueOnce({
        ok: true,
        json: async () => page.body,
        headers: new Headers(
          page.link === undefined ? {} : { link: page.link },
        ),
      });
    }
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

  /** Answers each request with the next page only after `delayMilliseconds`, unless its signal aborts first. */
  static slowPages(props: {
    pages: { body: unknown; link?: string }[];
    delayMilliseconds: number;
  }): void {
    const remaining = [...props.pages];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((resolve, reject) => {
            const page = remaining.shift();
            const timer = setTimeout(() => {
              resolve({
                ok: true,
                json: async () => page?.body,
                headers: new Headers(
                  page?.link === undefined ? {} : { link: page.link },
                ),
              });
            }, props.delayMilliseconds);
            init.signal.addEventListener('abort', () => {
              clearTimeout(timer);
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

const daemon = {
  kind: 'github-tagged',
  repository: 'Good-Ground-Collective/dash',
  tagPrefix: 'bench-daemon-v',
} as const;

class Release {
  static tag(
    tag: string,
    flags: { draft?: boolean; prerelease?: boolean } = {},
  ) {
    return {
      tag_name: tag,
      draft: flags.draft ?? false,
      prerelease: flags.prerelease ?? false,
    };
  }
}

describe('PublishedHarnessReleaseLookup by tag prefix', () => {
  it('ignores a newer root release and answers the newest bench-daemon one', async () => {
    const stub = StubbedFetch.pages([
      {
        body: [
          Release.tag('v2.0.0'),
          Release.tag('bench-daemon-v0.4.1'),
          Release.tag('bench-daemon-v0.4.0'),
        ],
      },
    ]);

    const latest = await new PublishedHarnessReleaseLookup().latest(daemon);

    expect(latest).toBe('0.4.1');
    expect(stub.mock.calls[0]?.[0]).toBe(
      'https://api.github.com/repos/Good-Ground-Collective/dash/releases?per_page=100',
    );
  });

  it('answers the highest version, not the first listed', async () => {
    StubbedFetch.pages([
      {
        body: [
          Release.tag('bench-daemon-v0.9.0'),
          Release.tag('bench-daemon-v0.10.0'),
        ],
      },
    ]);

    await expect(
      new PublishedHarnessReleaseLookup().latest(daemon),
    ).resolves.toBe('0.10.0');
  });
});

describe('PublishedHarnessReleaseLookup by tag prefix, past what does not count', () => {
  it('skips drafts and pre-releases', async () => {
    StubbedFetch.pages([
      {
        body: [
          Release.tag('bench-daemon-v0.6.0', { draft: true }),
          Release.tag('bench-daemon-v0.5.0-rc.1', { prerelease: true }),
          Release.tag('bench-daemon-v0.4.0'),
        ],
      },
    ]);

    await expect(
      new PublishedHarnessReleaseLookup().latest(daemon),
    ).resolves.toBe('0.4.0');
  });

  it('follows the next page when the first has no bench-daemon release', async () => {
    const stub = StubbedFetch.pages([
      {
        body: [Release.tag('v2.0.0')],
        link: '<https://api.github.com/repositories/1/releases?page=2>; rel="next"',
      },
      { body: [Release.tag('bench-daemon-v0.3.0')] },
    ]);

    const latest = await new PublishedHarnessReleaseLookup().latest(daemon);

    expect(latest).toBe('0.3.0');
    expect(stub.mock.calls[1]?.[0]).toBe(
      'https://api.github.com/repositories/1/releases?page=2',
    );
  });
});

describe('PublishedHarnessReleaseLookup of a slow multi-page release list', () => {
  it('gives up on the whole multi-page lookup within one budget, answering null', async () => {
    StubbedFetch.slowPages({
      delayMilliseconds: 120,
      pages: [
        {
          body: [Release.tag('v2.0.0')],
          link: '<https://api.github.com/repositories/1/releases?page=2>; rel="next"',
        },
        {
          body: [Release.tag('v1.0.0')],
          link: '<https://api.github.com/repositories/1/releases?page=3>; rel="next"',
        },
        { body: [Release.tag('bench-daemon-v0.3.0')] },
      ],
    });

    await expect(
      new PublishedHarnessReleaseLookup({ timeoutMilliseconds: 200 }).latest(
        daemon,
      ),
    ).resolves.toBeNull();
  });

  it('answers null when no release carries the prefix', async () => {
    StubbedFetch.pages([{ body: [Release.tag('v2.0.0')] }]);

    await expect(
      new PublishedHarnessReleaseLookup().latest(daemon),
    ).resolves.toBeNull();
  });

  it('answers null when GitHub answers something else', async () => {
    StubbedFetch.pages([{ body: { message: 'rate limited' } }]);

    await expect(
      new PublishedHarnessReleaseLookup().latest(daemon),
    ).resolves.toBeNull();
  });
});

describe('PublishedHarnessReleaseLookup of a plugin manifest', () => {
  const flightRules = {
    kind: 'github-file',
    repository: 'Good-Ground-Collective/flight-rules',
    path: 'dist/claude/.claude-plugin/plugin.json',
  } as const;

  it('reads the version from the file on the default branch', async () => {
    const stub = StubbedFetch.answering({
      body: { name: 'flight-rules', version: '3.40.0' },
    });

    const latest = await new PublishedHarnessReleaseLookup().latest(
      flightRules,
    );

    expect(latest).toBe('3.40.0');
    expect(stub.mock.calls[0]?.[0]).toBe(
      'https://raw.githubusercontent.com/Good-Ground-Collective/flight-rules/HEAD/dist/claude/.claude-plugin/plugin.json',
    );
  });

  it('answers null for a manifest with no version', async () => {
    StubbedFetch.answering({ body: { name: 'flight-rules' } });

    await expect(
      new PublishedHarnessReleaseLookup().latest(flightRules),
    ).resolves.toBeNull();
  });

  it('answers null for a version that is not a number', async () => {
    StubbedFetch.answering({ body: { version: 'next' } });

    await expect(
      new PublishedHarnessReleaseLookup().latest(flightRules),
    ).resolves.toBeNull();
  });
});

describe('PublishedHarnessReleaseLookup construction', () => {
  it.each([0, -1, 1.5])('rejects a timeout of %s', (timeoutMilliseconds) => {
    expect(
      () => new PublishedHarnessReleaseLookup({ timeoutMilliseconds }),
    ).toThrow(ZodError);
  });
});
