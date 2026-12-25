import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleActivity } from '#lib/objectives/__tests__/support/sample-activity.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleNotes } from '#lib/objectives/notes/__tests__/support/sample-notes.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import { MissionControlObjectiveDetailLoader } from '#lib/server/objectives/objective-detail-loader.ts';
import { DetailVisit, noteReadAt, noteScope } from './support/detail-visit.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const loader = new MissionControlObjectiveDetailLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => vi.restoreAllMocks());

describe('MissionControlObjectiveDetailLoader', () => {
  it('finds an initiative among every objective, whatever its status', async () => {
    const visit = new DetailVisit({ id: 'PVT_1', viewer: ada });

    const data = await loader.load(visit.event);

    expect(data.detail.status).toBe('loaded');
    expect(
      data.detail.status === 'loaded' ? data.detail.objective.id : null,
    ).toBe('PVT_1');
    expect(visit.queries).toContain(
      'GET /objectives?status=active%2Cparked%2Cdone',
    );
  });

  it('finds an epic inside its initiative', async () => {
    const data = await loader.load(
      new DetailVisit({ id: 'E_1', viewer: ada }).event,
    );

    expect(
      data.detail.status === 'loaded' ? data.detail.objective.title : null,
    ).toBe('Sign-in with passkeys');
  });

  it('answers 404 for an id nobody follows', async () => {
    await expect(
      loader.load(new DetailVisit({ id: 'PVT_gone', viewer: ada }).event),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('reads a failed objectives read as failed, without failing the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'PVT_1',
        viewer: ada,
        answer: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data).toEqual({
      detail: { status: 'failed' },
      mission: null,
      missionStart: null,
      missionChat: null,
      activity: { artifacts: [], waiting: [] },
      profile: { description: null, engineer: null },
      notes: {
        status: 'loaded',
        scope: noteScope,
        notes: [],
        readAt: noteReadAt,
      },
      research: { threads: [], benches: { benches: [], defaultBenchId: null } },
      area: null,
    });
  });

  it('sends a signed-out visitor to sign in and back', async () => {
    await expect(
      loader.load(new DetailVisit({ id: 'PVT_1', viewer: null }).event),
    ).rejects.toMatchObject({
      status: 303,
      location: '/sign-in?returnTo=%2Fobjectives%2FPVT_1',
    });
  });
});

describe('MissionControlObjectiveDetailLoader mission', () => {
  it('reads the mission over an epic alongside the objectives', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      mission: () => Response.json({ mission: SampleMissions.running() }),
    });

    const data = await loader.load(visit.event);

    expect(data.mission?.status.scope.title).toBe('Sync queue');
    expect(data.mission?.reportedAt).toEqual(new Date('2026-12-05T10:00:00Z'));
    expect(visit.queries).toContain('GET /objectives/E_1/mission');
  });

  it('has no mission for an epic no mission has run over', async () => {
    const data = await loader.load(
      new DetailVisit({ id: 'E_1', viewer: ada }).event,
    );

    expect(data.mission).toBeNull();
  });

  it('keeps the page when the mission read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        mission: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data.detail.status).toBe('loaded');
    expect(data.mission).toBeNull();
    expect(data.missionChat).toBeNull();
    expect(data.missionStart).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('MissionControlObjectiveDetailLoader initiative mission', () => {
  it('reads an initiative mission for the initiative page', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'PVT_1',
        viewer: ada,
        mission: () => Response.json({ mission: SampleMissions.initiative() }),
      }).event,
    );

    expect(data.mission?.status.scope.kind).toBe('initiative');
  });

  it('shows an epic inside a running initiative mission no panel of its own', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        mission: () => Response.json({ mission: SampleMissions.initiative() }),
      }).event,
    );

    expect(data.mission).toBeNull();
  });

  it('shows no epic mission over an initiative', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'PVT_1',
        viewer: ada,
        mission: () => Response.json({ mission: SampleMissions.running() }),
      }).event,
    );

    expect(data.mission).toBeNull();
  });
});

describe('MissionControlObjectiveDetailLoader activity', () => {
  it('reads what the agents published and wait on alongside the objectives', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      activity: () =>
        Response.json(JSON.parse(JSON.stringify(SampleActivity.of()))),
    });

    const data = await loader.load(visit.event);

    expect(data.activity.artifacts.map(({ title }) => title)).toEqual([
      'Settings page',
      'Empty states',
    ]);
    expect(data.activity.waiting).toHaveLength(1);
    expect(visit.queries).toContain('GET /objectives/E_1/activity');
  });

  it('shows the empty state when the activity read fails, without failing the page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        activity: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data.detail.status).toBe('loaded');
    expect(data.activity).toEqual({ artifacts: [], waiting: [] });
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('MissionControlObjectiveDetailLoader profile', () => {
  const engineer = {
    name: 'Grace Hopper',
    avatarUrl: null,
    source: 'jira-epic',
    inherited: false,
  };

  it('reads the stored engineer and description alongside the objectives', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      profile: () => Response.json({ description: '# Why', engineer }),
    });

    const data = await loader.load(visit.event);

    expect(data.profile).toEqual({ description: '# Why', engineer });
    expect(visit.queries).toContain('GET /objectives/E_1/detail');
  });

  it('marks the profile unread when the detail read fails, without failing the page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        profile: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data.detail.status).toBe('loaded');
    expect(data.profile).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('MissionControlObjectiveDetailLoader notes', () => {
  const wireNotes = () =>
    Response.json({
      scope: noteScope,
      readAt: noteReadAt,
      notes: [
        JSON.parse(JSON.stringify(SampleNotes.decision({ isNew: true }))),
      ],
    });

  it('reads the notes with their scope and read time and leaves marking them seen to the Notes section', async () => {
    const visit = new DetailVisit({ id: 'E_1', viewer: ada, notes: wireNotes });

    const data = await loader.load(visit.event);

    expect(data.notes).toMatchObject({
      status: 'loaded',
      scope: noteScope,
      readAt: noteReadAt,
      notes: [{ kind: 'decision', isNew: true }],
    });
    expect(visit.queries).toContain('GET /objectives/E_1/notes');
    expect(visit.queries).not.toContain('POST /objectives/E_1/notes/seen');
  });

  it('a failed notes read leaves the page working', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      notes: () => new Response('down', { status: 503 }),
    });

    const data = await loader.load(visit.event);

    expect(data.detail.status).toBe('loaded');
    expect(data.notes).toEqual({ status: 'failed' });
    expect(warn).toHaveBeenCalledOnce();
  });

  it('passes on the area the address asks for', async () => {
    const data = await loader.load(
      new DetailVisit({ id: 'E_1', viewer: ada, query: '?area=tooling' }).event,
    );

    expect(data.area).toBe('tooling');
  });
});

describe('MissionControlObjectiveDetailLoader research', () => {
  const threadSummary = {
    id: '20000000-0000-4000-8000-000000000001',
    title: 'Which queue?',
    status: 'open',
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: '2026-12-05T10:00:00.000Z',
    answeredAt: null,
    latestTask: SampleTasks.task({
      state: 'done',
      resultArtifactId: 'artifact-1',
    }),
  };

  it('reads the threads linked to the objective and the benches a question can go to', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      research: () => Response.json({ threads: [threadSummary] }),
    });

    const data = await loader.load(visit.event);

    expect(data.research.threads?.map(({ title }) => title)).toEqual([
      'Which queue?',
    ]);
    expect(data.research.benches).toEqual({
      benches: [],
      defaultBenchId: null,
    });
    expect(visit.queries).toContain('GET /objectives/E_1/tasks');
  });

  it('keeps the page when the research read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        research: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data.detail.status).toBe('loaded');
    expect(data.research.threads).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});
