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
  private readonly search: string;
  private readonly cookie: string | undefined;

  constructor(props: {
    cookie?: string | undefined;
    viewer: Viewer | null;
    answers?: Record<string, () => Response>;
    search?: string;
  }) {
    this.viewer = props.viewer;
    this.answers = props.answers ?? {};
    this.search = props.search ?? '';
    this.cookie = props.cookie;
  }

  get event(): ObjectivesPageLoadEvent {
    return {
      url: new URL(`http://localhost/objectives${this.search}`),
      cookies: { get: () => this.cookie },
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

class FeedBody {
  static connection(props: {
    id: string;
    kind: 'owned' | 'guest';
    login: string;
    accountKind: 'organization' | 'user';
  }) {
    return {
      id: props.id,
      accountLogin: props.login,
      kind: props.kind,
      accountKind: props.accountKind,
      lastSyncedAt: null,
      lastError: null,
      truncated: null,
    };
  }

  static of(connections: object[]) {
    return {
      connections,
      reviewRequests: [],
      myPullRequests: [],
      recentMerges: [],
      releases: [],
      failedRuns: [],
      defaultBranches: [],
      assignedIssues: [],
    };
  }
}

const objectivesAnswers = {
  '/onboarding/checklist': () => Response.json({ items: [] }),
  '/objectives': () => Response.json(objectives),
  '/objectives/orphans': () => Response.json({ orphans: [] }),
};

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
      githubConnections: { status: 'failed' },
      collapsedInitiatives: [],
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
      githubConnections: { status: 'failed' },
      collapsedInitiatives: [],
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

describe('MissionControlObjectivesPageLoader remembered filter', () => {
  it('sends a bare visit to the filter the person last chose', async () => {
    const visit = new ObjectivesVisit({
      viewer: ada,
      answers: {
        '/objectives/settings': () =>
          Response.json({
            show: ['parked'],
            priority: ['P1'],
            due: [],
            source: [],
          }),
      },
    });

    await expect(loader.load(visit.event)).rejects.toMatchObject({
      status: 303,
      location: '/objectives?show=parked&priority=P1',
    });
  });

  it('opens a bare visit unfiltered when nothing was saved or Mission Control cannot say', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const empty = new ObjectivesVisit({
      viewer: ada,
      answers: {
        '/objectives/settings': () =>
          Response.json({ show: [], priority: [], due: [], source: [] }),
        '/objectives': () => Response.json(objectives),
      },
    });
    const down = new ObjectivesVisit({ viewer: ada });

    await expect(loader.load(empty.event)).resolves.toBeDefined();
    await expect(loader.load(down.event)).resolves.toBeDefined();
  });

  it('shows the URL’s filter over the saved one, without reading the saved one', async () => {
    const visit = new ObjectivesVisit({
      viewer: ada,
      search: '?due=week',
      answers: { '/objectives': () => Response.json(objectives) },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await loader.load(visit.event);

    expect(visit.requested).not.toContain('/objectives/settings');
    expect(visit.objectiveQueries).toContain('?status=active');
  });
});

describe('MissionControlObjectivesPageLoader GitHub connections', () => {
  it('offers a picker for every owned connection of the GitHub feed, whatever the objectives say, and none for a guest one', async () => {
    const visit = new ObjectivesVisit({
      viewer: ada,
      answers: {
        ...objectivesAnswers,
        '/integrations/github/feed': () =>
          Response.json(
            FeedBody.of([
              FeedBody.connection({
                id: 'c1',
                kind: 'owned',
                login: 'acme',
                accountKind: 'organization',
              }),
              FeedBody.connection({
                id: 'c2',
                kind: 'owned',
                login: 'ada',
                accountKind: 'user',
              }),
              FeedBody.connection({
                id: 'c3',
                kind: 'guest',
                login: 'friend',
                accountKind: 'organization',
              }),
            ]),
          ),
      },
    });

    const data = await loader.load(visit.event);

    expect(data.githubConnections).toEqual({
      status: 'loaded',
      connections: [
        { id: 'c1', accountLogin: 'acme' },
        { id: 'c2', accountLogin: 'ada' },
      ],
    });
  });

  it('says the connections could not be loaded, not that there are none, when the GitHub feed read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new ObjectivesVisit({
      viewer: ada,
      answers: {
        ...objectivesAnswers,
        '/integrations/github/feed': () =>
          new Response('down', { status: 503 }),
      },
    });

    const data = await loader.load(visit.event);

    expect(data.githubConnections).toEqual({ status: 'failed' });
    expect(data.objectives.status).toBe('loaded');
  });
});

describe('MissionControlObjectivesPageLoader collapsed initiatives', () => {
  const answers = { '/objectives': () => Response.json(objectives) };

  async function collapsed(cookie: string | undefined): Promise<string[]> {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new ObjectivesVisit({ viewer: ada, answers, cookie });
    return (await loader.load(visit.event)).collapsedInitiatives;
  }

  it('hands the page what this viewer folded away', async () => {
    const cookie = JSON.stringify({ viewer: 'u1', ids: ['I_1', 'I_2'] });

    expect(await collapsed(cookie)).toEqual(['I_1', 'I_2']);
  });

  it('reads everything expanded with no cookie, a bad one, or another viewer’s', async () => {
    expect(await collapsed(undefined)).toEqual([]);
    expect(await collapsed('{not json')).toEqual([]);
    expect(
      await collapsed(JSON.stringify({ viewer: 'u2', ids: ['I_1'] })),
    ).toEqual([]);
  });
});
