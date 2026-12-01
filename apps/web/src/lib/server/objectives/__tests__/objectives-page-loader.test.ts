import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import {
  MissionControlObjectivesPageLoader,
  type ObjectivesPageLoadEvent,
} from '#lib/server/objectives/objectives-page-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const objectives = { connections: [], initiatives: [] };

class ObjectivesVisit {
  readonly requested: string[] = [];
  readonly objectiveQueries: string[] = [];
  private readonly viewer: Viewer | null;
  private readonly answers: Record<string, () => Response>;

  constructor(props: {
    viewer: Viewer | null;
    answers?: Record<string, () => Response>;
  }) {
    this.viewer = props.viewer;
    this.answers = props.answers ?? {};
  }

  get event(): ObjectivesPageLoadEvent {
    return {
      url: new URL('http://localhost/objectives'),
      parent: async () => ({ viewer: this.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const url = new URL(String(input));
        this.requested.push(url.pathname);
        if (url.pathname === '/objectives') {
          this.objectiveQueries.push(url.search);
        }
        const answer = this.answers[url.pathname];
        return answer === undefined
          ? new Response('down', { status: 503 })
          : answer();
      },
    };
  }
}

const loader = new MissionControlObjectivesPageLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlObjectivesPageLoader', () => {
  it('reads the filtered objectives, every objective and the orphans', async () => {
    const visit = new ObjectivesVisit({
      viewer: ada,
      answers: {
        '/onboarding/checklist': () =>
          Response.json({ items: [{ id: 'connectGitHub', done: true }] }),
        '/objectives': () => Response.json(objectives),
        '/objectives/orphans': () => Response.json({ orphans: [] }),
      },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(visit.event);

    expect(data).toEqual({
      objectives: {
        status: 'loaded',
        objectives,
        anyInitiative: false,
        githubConnected: true,
      },
      everyObjective: {
        status: 'loaded',
        objectives,
        anyInitiative: false,
        githubConnected: true,
      },
      orphans: [],
    });
    expect(new Set(visit.objectiveQueries)).toEqual(
      new Set(['?status=active', '?status=active%2Cparked%2Cdone']),
    );
  });

  it('keeps the page when Mission Control is down, marking objectives failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new ObjectivesVisit({ viewer: ada });

    await expect(loader.load(visit.event)).resolves.toEqual({
      objectives: { status: 'failed' },
      everyObjective: { status: 'failed' },
      orphans: [],
    });
  });

  it('sends a signed-out visitor to sign in without asking Mission Control anything', async () => {
    const visit = new ObjectivesVisit({ viewer: null });

    await expect(loader.load(visit.event)).rejects.toMatchObject({
      status: 303,
      location: '/sign-in',
    });
    expect(visit.requested).toEqual([]);
  });
});
