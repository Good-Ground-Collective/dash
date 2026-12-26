import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import type { AddressedPageLoadEvent } from '#lib/server/auth-page-loader.ts';
import { MissionControlAgentSessionsLoader } from '#lib/server/agents/agent-sessions-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

class Visit {
  static of(props: {
    viewer: Viewer | null;
    answer: () => Response;
    path?: string;
  }): AddressedPageLoadEvent & { requested: string[] } {
    const requested: string[] = [];
    return {
      requested,
      url: new URL(`https://dash.example.test${props.path ?? '/agents'}`),
      parent: async () => ({ viewer: props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        requested.push(new URL(String(input)).pathname);
        return props.answer();
      },
    };
  }
}

const loader = new MissionControlAgentSessionsLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlAgentSessionsLoader', () => {
  it('reads the sessions for a signed-in person', async () => {
    const event = Visit.of({
      viewer: ada,
      answer: () => Response.json({ sessions: [] }),
    });

    await expect(loader.page(event)).resolves.toEqual({
      agents: { status: 'loaded', sessions: [] },
    });
    expect(event.requested).toEqual(['/api/agents/sessions']);
  });

  it('sends a signed-out visitor to sign in without asking Mission Control', async () => {
    const event = Visit.of({
      viewer: null,
      answer: () => Response.json({ sessions: [] }),
    });

    await expect(loader.page(event)).rejects.toMatchObject({
      status: 303,
      location: '/sign-in?returnTo=%2Fagents',
    });
    expect(event.requested).toEqual([]);
  });

  it('brings a signed-out visitor back to the address they asked for', async () => {
    const event = Visit.of({
      viewer: null,
      answer: () => Response.json({ sessions: [] }),
      path: '/agents?session=s1&workspace=w1',
    });

    await expect(loader.page(event)).rejects.toMatchObject({
      location: `/sign-in?returnTo=${encodeURIComponent('/agents?session=s1&workspace=w1')}`,
    });
  });

  it('says when the person has no active workspace', async () => {
    const event = Visit.of({
      viewer: ada,
      answer: () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    });

    await expect(loader.page(event)).resolves.toEqual({
      agents: { status: 'no-active-workspace' },
    });
  });

  it('still renders the page when Mission Control fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({
      viewer: ada,
      answer: () => Response.json({ code: 'UNAVAILABLE' }, { status: 503 }),
    });

    await expect(loader.page(event)).resolves.toEqual({
      agents: { status: 'failed' },
    });
  });
});
