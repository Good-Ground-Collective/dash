import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { Viewer } from '#lib/api/mission-control.ts';
import {
  type AgentProfilePageEvent,
  MissionControlAgentProfilesLoader,
} from '#lib/server/agents/agent-profiles-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const agentId = 'a0000000-0000-4000-8000-000000000001';
const profilePath = `/api/agent-profiles/${agentId}`;
const accountsPath = '/api/auth/service-accounts/list';

const reviewer: AgentProfile = {
  id: agentId,
  name: 'Reviewer',
  persona: '',
  personaEnabled: true,
  plugins: ['flight-rules@flight-rules'],
  benches: [],
  githubApp: null,
  archivedAt: null,
};

/** One visit to an agent's page, with Mission Control answering each path through `answer`. */
class Visit {
  static of(props: {
    id?: string;
    answer: (
      path: string,
      signal: AbortSignal | null | undefined,
    ) => Response | Promise<Response>;
  }): AgentProfilePageEvent & { requested: string[] } {
    const requested: string[] = [];
    return {
      requested,
      params: { id: props.id ?? agentId },
      parent: async () => ({ viewer: ada, recoveryCodes: null }),
      fetch: async (input, init) => {
        const { pathname } = new URL(String(input));
        requested.push(pathname);
        return props.answer(pathname, init?.signal);
      },
    };
  }

  static noBenches(): Response {
    return Response.json({ serviceAccounts: [] });
  }

  /** No answer at all: it settles only when the request is aborted. */
  static async silence(
    signal: AbortSignal | null | undefined,
  ): Promise<Response> {
    return new Promise((_, reject) => {
      signal?.addEventListener('abort', () => {
        reject(signal.reason);
      });
    });
  }

  static failure(status: number): Response {
    return Response.json({ code: 'UNAVAILABLE' }, { status });
  }
}

const loader = new MissionControlAgentProfilesLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MissionControlAgentProfilesLoader profile', () => {
  it('answers 404 for an id that isn’t one, without asking Mission Control', async () => {
    const event = Visit.of({ id: 'nope', answer: () => Visit.noBenches() });

    await expect(loader.profile(event)).rejects.toMatchObject({ status: 404 });
    expect(event.requested).toEqual([]);
  });

  it('answers 404 for a profile this workspace doesn’t have, saying so', async () => {
    const event = Visit.of({
      answer: (path) =>
        path === profilePath ? Visit.failure(404) : Visit.noBenches(),
    });

    await expect(loader.profile(event)).rejects.toMatchObject({
      status: 404,
      body: { message: 'That agent isn’t in this workspace, or it’s gone.' },
    });
  });
});

describe('MissionControlAgentProfilesLoader degraded reads', () => {
  it('still renders the page when the profile can’t be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({
      answer: (path) =>
        path === profilePath ? Visit.failure(500) : Visit.noBenches(),
    });

    await expect(loader.profile(event)).resolves.toEqual({
      agent: { status: 'failed' },
    });
  });

  it('keeps the selected plugins when the benches can’t be listed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({
      answer: (path) =>
        path === accountsPath ? Visit.failure(500) : Response.json(reviewer),
    });

    await expect(loader.profile(event)).resolves.toEqual({
      agent: {
        status: 'loaded',
        profile: reviewer,
        plugins: [{ id: 'flight-rules@flight-rules', selected: true }],
        benches: null,
        tokens: null,
        jira: { kind: 'failed' },
      },
    });
  });
});

describe('MissionControlAgentProfilesLoader Jira', () => {
  const answered = (jira: Response) =>
    Visit.of({
      answer: (path) => {
        if (path === profilePath) return Response.json(reviewer);
        if (path === accountsPath) return Visit.noBenches();
        if (path === '/api/jira/agent-access') return jira;
        return Response.json({ tokens: [] });
      },
    });

  it('reads what agents use on each site', async () => {
    const event = answered(Response.json({ sites: [] }));

    await expect(loader.profile(event)).resolves.toMatchObject({
      agent: {
        jira: { kind: 'listed', list: { sites: [], installUrl: null } },
      },
    });
  });

  it('says a Mission Control without the list has none', async () => {
    const event = answered(Visit.failure(404));

    await expect(loader.profile(event)).resolves.toMatchObject({
      agent: { status: 'loaded', jira: { kind: 'absent' } },
    });
  });

  it('gives up on a list that never answers within 5 seconds, and still loads the profile', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException('Timed out', 'TimeoutError'));
      }, milliseconds);
      return controller.signal;
    });
    const event = Visit.of({
      answer: (path, signal) => {
        if (path === profilePath) return Response.json(reviewer);
        if (path === accountsPath) return Visit.noBenches();
        if (path === '/api/jira/agent-access') return Visit.silence(signal);
        return Response.json({ tokens: [] });
      },
    });

    const page = loader.profile(event);
    await vi.advanceTimersByTimeAsync(5000);

    await expect(page).resolves.toMatchObject({
      agent: {
        status: 'loaded',
        profile: reviewer,
        jira: { kind: 'failed' },
      },
    });
  });
});

describe('MissionControlAgentProfilesLoader tokens', () => {
  it('marks which tokens this agent is lent and pinned to', async () => {
    const token = {
      id: '40000000-0000-4000-8000-000000000001',
      label: 'Laptop',
      lastFour: 'a1b2',
      broken: false,
      fiveHour: null,
      lastUsedAt: null,
      lentTo: [{ agentProfileId: agentId, pinned: true }],
    };
    const event = Visit.of({
      answer: (path) => {
        if (path === profilePath) return Response.json(reviewer);
        if (path === accountsPath) return Visit.noBenches();
        return Response.json({ tokens: [token] });
      },
    });

    await expect(loader.profile(event)).resolves.toMatchObject({
      agent: {
        tokens: [{ id: token.id, lent: true, pinned: true }],
      },
    });
  });
});

describe('MissionControlAgentProfilesLoader plugin choices', () => {
  it('reads the benches’ plugins without waiting for the profile', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const profile = Promise.withResolvers<Response>();
    const event = Visit.of({
      answer: (path) => {
        if (path === profilePath) return profile.promise;
        if (path !== accountsPath) return Visit.failure(500);
        return Response.json({
          serviceAccounts: [
            {
              id: 'studio',
              kind: 'bench',
              name: 'Studio Mac',
              benchId: 'studio-mac',
              agentName: null,
              description: '',
              hue: null,
              scopes: [],
              createdAt: '2026-01-01T00:00:00.000Z',
              keys: [],
            },
          ],
        });
      },
    });

    const page = loader.profile(event);

    await vi.waitFor(() => {
      expect(event.requested).toHaveLength(5);
    });
    profile.resolve(Response.json(reviewer));
    await expect(page).resolves.toMatchObject({
      agent: { status: 'loaded' },
    });
  });
});
