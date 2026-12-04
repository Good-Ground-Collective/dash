import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleBriefings } from '#lib/briefing/__tests__/support/sample-briefings.ts';
import {
  type HomeLoadEvent,
  MissionControlHomeLoader,
} from '#lib/server/home-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const checklist = { items: [{ id: 'connectGitHub', done: false }] };

const objectives = { connections: [], initiatives: [] };

const orphan = {
  id: 'PVT_gone',
  kind: 'initiative',
  title: 'Old roadmap',
  url: 'https://github.com/orgs/acme/projects/9',
  orphanedAt: '2026-11-20T10:00:00.000Z',
  kept: false,
  overlay: {
    parked: true,
    manualProgress: null,
    priority: 'P2',
    dueDate: null,
  },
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

class HomeVisit {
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

  get event(): HomeLoadEvent {
    return {
      url: new URL('http://localhost/'),
      parent: async () => ({ viewer: this.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const url = new URL(String(input));
        const path = url.pathname;
        this.requested.push(path);
        if (path === '/objectives') this.objectiveQueries.push(url.search);
        const answer = this.answers[path];
        return answer === undefined
          ? new Response('down', { status: 503 })
          : answer();
      },
    };
  }
}

const loader = new MissionControlHomeLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlHomeLoader', () => {
  it('reads the setup checklist, objectives, the GitHub feed and the briefing for a signed-in person', async () => {
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/onboarding/checklist': () => Response.json(checklist),
        '/integrations/github/feed': () => Response.json(feed),
        '/objectives': () => Response.json(objectives),
        '/objectives/orphans': () => Response.json({ orphans: [orphan] }),
        '/briefings': () => Response.json(briefings),
        '/api/agents/sessions': () => Response.json({ sessions: [] }),
        '/api/benches': () => Response.json({ benches: [] }),
      },
    });

    await expect(loader.load(visit.event)).resolves.toEqual({
      checklist,
      agents: { status: 'loaded', sessions: [] },
      benches: { status: 'loaded', benches: [] },
      orphans: [{ ...orphan, orphanedAt: new Date(orphan.orphanedAt) }],
      github: { status: 'loaded', feed },
      briefing: { status: 'loaded', briefings },
      objectives: {
        status: 'loaded',
        objectives,
        anyInitiative: false,
        githubConnected: false,
      },
      everyObjective: {
        status: 'loaded',
        objectives,
        anyInitiative: false,
        githubConnected: false,
      },
    });
    expect(visit.requested.toSorted()).toEqual([
      '/api/agents/sessions',
      '/api/benches',
      '/api/benches/settings',
      '/briefings',
      '/integrations/github/feed',
      '/objectives',
      '/objectives',
      '/objectives',
      '/objectives/orphans',
      '/onboarding/checklist',
    ]);
  });
});

describe('MissionControlHomeLoader, every objective', () => {
  it('reads parked and done objectives too, whatever the page’s filter shows', async () => {
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/objectives': () =>
          Response.json({
            connections: [],
            initiatives: [{ id: 'PVT_1' }],
          }),
      },
    });

    await loader.load(visit.event);

    expect(visit.objectiveQueries.toSorted()).toEqual([
      '?status=active',
      '?status=active%2Cparked%2Cdone',
    ]);
  });
});

describe('MissionControlHomeLoader, the briefing', () => {
  it('keeps the rest of home when the briefing read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/onboarding/checklist': () => Response.json(checklist),
        '/integrations/github/feed': () => Response.json(feed),
        '/objectives': () => Response.json(objectives),
      },
    });

    const data = await loader.load(visit.event);

    expect(data.briefing).toEqual({ status: 'failed' });
    expect(data.github).toEqual({ status: 'loaded', feed });
  });

  it('marks the briefing failed, not empty, when its sections are malformed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const malformed = {
      ...briefings,
      latest: {
        ...SampleBriefings.run(),
        sections: { opening: 'text', actions: [], closing: [] },
      },
    };
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/onboarding/checklist': () => Response.json(checklist),
        '/integrations/github/feed': () => Response.json(feed),
        '/objectives': () => Response.json(objectives),
        '/briefings': () => Response.json(malformed),
      },
    });

    const data = await loader.load(visit.event);

    expect(data.briefing).toEqual({ status: 'failed' });
    expect(data.github).toEqual({ status: 'loaded', feed });
  });
});

describe('MissionControlHomeLoader, whether GitHub is connected', () => {
  it('counts GitHub as connected when the checklist says so, before objectives list the connection', async () => {
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/onboarding/checklist': () =>
          Response.json({ items: [{ id: 'connectGitHub', done: true }] }),
        '/integrations/github/feed': () => Response.json(feed),
        '/objectives': () => Response.json(objectives),
      },
    });

    const data = await loader.load(visit.event);

    expect(data.objectives).toMatchObject({ githubConnected: true });
  });

  it('counts GitHub as connected when the feed lists a connection', async () => {
    const connected = {
      ...feed,
      connections: [
        {
          id: 'c1',
          accountLogin: 'acme',
          kind: 'owned',
          accountKind: 'organization',
          lastSyncedAt: null,
          lastError: null,
          truncated: null,
        },
      ],
    };
    const visit = new HomeVisit({
      viewer: ada,
      answers: {
        '/integrations/github/feed': () => Response.json(connected),
        '/objectives': () => Response.json(objectives),
      },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(visit.event);

    expect(data.objectives).toMatchObject({ githubConnected: true });
  });
});

describe('MissionControlHomeLoader when reads fail', () => {
  it('keeps the checklist when the feed and objectives fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new HomeVisit({
      viewer: ada,
      answers: { '/onboarding/checklist': () => Response.json(checklist) },
    });

    await expect(loader.load(visit.event)).resolves.toEqual({
      checklist,
      github: { status: 'failed' },
      objectives: { status: 'failed' },
      everyObjective: { status: 'failed' },
      orphans: [],
      briefing: { status: 'failed' },
      agents: { status: 'failed' },
      benches: { status: 'failed' },
    });
  });

  it('asks nothing for a signed-out visitor', async () => {
    const visit = new HomeVisit({ viewer: null });

    await expect(loader.load(visit.event)).resolves.toEqual({
      checklist: null,
      github: null,
      objectives: null,
      everyObjective: null,
      orphans: [],
      briefing: null,
      agents: null,
      benches: null,
    });
    expect(visit.requested).toEqual([]);
  });

  it('leaves the card out and marks the feed failed when Mission Control is down', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new HomeVisit({ viewer: ada });

    await expect(loader.load(visit.event)).resolves.toEqual({
      checklist: null,
      github: { status: 'failed' },
      objectives: { status: 'failed' },
      everyObjective: { status: 'failed' },
      orphans: [],
      briefing: { status: 'failed' },
      agents: { status: 'failed' },
      benches: { status: 'failed' },
    });
    expect(warn).toHaveBeenCalledTimes(9);
  });
});
