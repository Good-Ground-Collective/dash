import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';
import { MissionControlSettingsLoader } from '#lib/server/settings-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const feed = {
  connections: [],
  reviewRequests: [],
  myPullRequests: [],
  recentMerges: [],
  releases: [],
  failedRuns: [],
  defaultBranches: [],
  unreadableRepositories: [],
  assignedIssues: [],
};

const briefings = {
  configured: true,
  latest: null,
  lastRun: null,
  history: [],
  budget: {
    month: '2026-11',
    spentUsd: 1.5,
    capUsd: 100,
    runs: 3,
    reached: false,
  },
  running: null,
};

class Visit {
  static of(answers: Record<string, () => Response>): AuthPageLoadEvent {
    return {
      parent: async () => ({ viewer: ada, recoveryCodes: null }),
      fetch: async (input) => {
        const answer = answers[new URL(String(input)).pathname];
        return answer === undefined
          ? new Response('down', { status: 503 })
          : answer();
      },
    };
  }

  static signedOut(fetched: string[]): AuthPageLoadEvent {
    return {
      parent: async () => ({ viewer: null, recoveryCodes: null }),
      fetch: async (input) => {
        fetched.push(new URL(String(input)).pathname);
        return Response.json([]);
      },
    };
  }
}

const loader = new MissionControlSettingsLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlSettingsLoader', () => {
  it('gives every section the signed-in viewer', async () => {
    await expect(loader.viewer(Visit.of({}))).resolves.toEqual({
      viewer: ada,
    });
  });

  it('loads the GitHub feed for the connections section', async () => {
    const event = Visit.of({
      '/integrations/github/feed': () => Response.json(feed),
    });

    await expect(loader.github(event)).resolves.toEqual({
      github: { status: 'loaded', feed },
    });
  });

  it('keeps the connections section when the feed fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(loader.github(Visit.of({}))).resolves.toMatchObject({
      github: { status: 'failed' },
    });
  });

  it('loads the App’s webhook beside the feed for Settings › GitHub', async () => {
    const webhook = {
      appUrl: 'https://github.com/apps/dash-synthetic',
      lastDeliveryAt: null,
      lastEvent: null,
    };
    const event = Visit.of({
      '/integrations/github/feed': () => Response.json(feed),
      '/api/github/webhook': () => Response.json(webhook),
    });

    await expect(loader.githubIntegration(event)).resolves.toEqual({
      github: { status: 'loaded', feed },
      webhook: { status: 'loaded', webhook },
    });
  });

  it('keeps Settings › GitHub when the webhook can’t be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(loader.githubIntegration(Visit.of({}))).resolves.toMatchObject(
      { webhook: { status: 'failed' } },
    );
  });
});

describe('MissionControlSettingsLoader security', () => {
  it('loads the passkeys and the devices for the security section', async () => {
    const event = Visit.of({
      '/api/auth/passkey/list-user-passkeys': () => Response.json([]),
      '/api/auth/device-tokens/list': () =>
        Response.json({
          devices: [
            {
              id: 'd1',
              name: 'Ada’s iPhone',
              platform: 'ios',
              createdAt: '2026-11-26T18:00:00.000Z',
              lastUsedAt: null,
            },
          ],
        }),
    });

    await expect(loader.security(event)).resolves.toEqual({
      passkeys: [],
      devices: [
        {
          id: 'd1',
          name: 'Ada’s iPhone',
          platform: 'ios',
          createdAt: new Date('2026-11-26T18:00:00.000Z'),
          lastUsedAt: null,
        },
      ],
    });
  });

  it('keeps the security section when the devices can’t be listed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({
      '/api/auth/passkey/list-user-passkeys': () => Response.json([]),
    });

    await expect(loader.security(event)).resolves.toEqual({
      passkeys: [],
      devices: null,
    });
  });
});

describe('MissionControlSettingsLoader watched checks', () => {
  const chosen = {
    rules: [{ id: 'r1', pattern: 'Deploy*' }],
    overrides: [],
  };

  it('loads the feed and the person’s choices for the watched checks section', async () => {
    const event = Visit.of({
      '/integrations/github/feed': () => Response.json(feed),
      '/integrations/github/watched-checks': () => Response.json(chosen),
    });

    await expect(loader.watchedChecks(event)).resolves.toMatchObject({
      watched: { status: 'loaded', chosen },
    });
  });

  it('keeps the section when either read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({
      '/integrations/github/feed': () => Response.json(feed),
    });

    await expect(loader.watchedChecks(event)).resolves.toEqual({
      watched: { status: 'failed' },
    });
  });
});

describe('MissionControlSettingsLoader benches', () => {
  const bench = {
    benchId: 'studio-mac',
    name: 'Studio Mac',
    pairerUserId: '10000000-0000-4000-8000-0000000000a0',
    personal: false,
    os: 'darwin',
    defaults: { watchList: ['claude'], samplingIntervalSeconds: 30 },
    overrides: { added: [], removed: [], samplingIntervalSeconds: null },
    effective: { watchList: ['claude'], samplingIntervalSeconds: 30 },
  };

  it('loads the person’s benches for the benches section', async () => {
    const event = Visit.of({
      '/api/benches/settings': () => Response.json({ benches: [bench] }),
    });

    await expect(loader.benches(event)).resolves.toEqual({
      benches: { status: 'loaded', benches: [bench] },
    });
  });

  it('keeps the section when the read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(loader.benches(Visit.of({}))).resolves.toEqual({
      benches: { status: 'failed' },
    });
  });
});

describe('MissionControlSettingsLoader briefing and sign-in', () => {
  it('sends a signed-in viewer from /settings to the first section', async () => {
    await expect(loader.index(Visit.of({}))).rejects.toMatchObject({
      status: 307,
      location: '/settings/profile',
    });
  });

  it('loads the briefing for the spend section', async () => {
    const event = Visit.of({
      '/briefings': () => Response.json(briefings),
    });

    await expect(loader.briefing(event)).resolves.toEqual({
      briefing: { status: 'loaded', briefings },
    });
  });

  it('says a person with no active workspace has none', async () => {
    const event = Visit.of({
      '/briefings': () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    });

    await expect(loader.briefing(event)).resolves.toEqual({
      briefing: { status: 'no-active-workspace' },
    });
  });

  it('keeps the spend section when the briefing fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(loader.briefing(Visit.of({}))).resolves.toEqual({
      briefing: { status: 'failed' },
    });
  });

  it.each([
    'index',
    'viewer',
    'security',
    'github',
    'githubIntegration',
    'watchedChecks',
    'benches',
    'briefing',
  ] as const)(
    'sends a signed-out visitor to sign in from %s without reading anything',
    async (section) => {
      const fetched: string[] = [];

      await expect(
        loader[section](Visit.signedOut(fetched)),
      ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
      expect(fetched).toEqual([]);
    },
  );
});
