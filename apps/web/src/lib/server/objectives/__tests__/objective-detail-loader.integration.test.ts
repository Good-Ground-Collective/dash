import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import type { TaskState } from '#lib/api/tasks/task-contracts.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import { MissionControlObjectiveDetailLoader } from '#lib/server/objectives/objective-detail-loader.ts';
import { DetailVisit } from '#lib/server/objectives/__tests__/support/detail-visit.ts';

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

afterEach(() => {
  vi.restoreAllMocks();
});

/** A mission read with the person's chat on the objective in `state`. */
class ChatReply {
  static in(state: TaskState) {
    return () =>
      Response.json({
        mission: null,
        missionChat: SampleMissionChats.in(state),
      });
  }
}

describe('MissionControlObjectiveDetailLoader missionStart', () => {
  it('offers an epic no mission runs over, filled from the person’s account', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        connect: () =>
          Response.json({ account: { login: 'ada' }, connections: [] }),
      }).event,
    );

    expect(data.missionStart).toMatchObject({
      kind: 'epic',
      objectiveId: 'E_1',
      login: 'ada',
      baseBranch: 'main',
      agents: [],
      tokens: [],
    });
  });

  it.each(['queued', 'running', 'waiting_on_you', 'resumable'] as const)(
    'offers nothing while the mission chat is %s',
    async (state) => {
      const data = await loader.load(
        new DetailVisit({
          id: 'E_1',
          viewer: ada,
          mission: ChatReply.in(state),
        }).event,
      );

      expect(data.missionStart).toBeNull();
    },
  );

  it('offers again once the mission chat has ended', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        mission: ChatReply.in('cancelled'),
      }).event,
    );

    expect(data.missionStart).not.toBeNull();
  });

  it('keeps the offer when the agents read fails, without them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        agents: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(data.missionStart?.agents).toBeNull();
  });
});

describe('MissionControlObjectiveDetailLoader missionStart under an initiative', () => {
  it('offers nothing on an epic while its initiative’s mission chat is open', async () => {
    const visit = new DetailVisit({
      id: 'E_1',
      viewer: ada,
      mission: (pathname) =>
        pathname === '/objectives/PVT_1/mission'
          ? ChatReply.in('running')()
          : Response.json({ mission: null }),
    });

    const data = await loader.load(visit.event);

    expect(visit.queries).toContain('GET /objectives/PVT_1/mission');
    expect(data.missionStart).toBeNull();
  });

  it('reads the initiative’s mission without waiting for the page’s other reads', async () => {
    const visit = new DetailVisit({ id: 'E_1', viewer: ada });
    const { event } = visit;
    const held = Promise.withResolvers<void>();

    const loading = loader.load({
      ...event,
      fetch: async (input, init) => {
        if (String(input).endsWith('/activity')) await held.promise;
        return event.fetch(input, init);
      },
    });
    await vi.waitFor(() =>
      expect(visit.queries).toContain('GET /objectives/PVT_1/mission'),
    );
    held.resolve();

    expect((await loading).missionStart?.initiativeTitle).toBe('Launch');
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

  it('shows an epic the initiative mission that covers it, with that initiative', async () => {
    const data = await loader.load(
      new DetailVisit({
        id: 'E_1',
        viewer: ada,
        mission: () =>
          Response.json({
            mission: {
              ...SampleMissions.initiative(),
              coveredBy: { kind: 'initiative', id: 'PVT_1', title: 'Launch' },
            },
          }),
      }).event,
    );

    expect(data.mission?.coveredBy?.title).toBe('Launch');
    expect(data.coveringInitiative?.id).toBe('PVT_1');
  });
});

describe('MissionControlObjectiveDetailLoader epic-scoped mission', () => {
  it.each([
    {
      name: 'shows a standalone epic its own epic mission',
      standalone: true,
      shownKind: 'epic',
    },
    {
      name: 'shows an initiative with no epics yet no epic mission',
      standalone: false,
      shownKind: undefined,
    },
  ])('$name', async ({ standalone, shownKind }) => {
    const objective = SampleObjectives.initiative({
      id: 'E_alone',
      standalone,
      epics: [],
    });
    const data = await loader.load(
      new DetailVisit({
        id: 'E_alone',
        viewer: ada,
        answer: () =>
          Response.json({
            connections: [SampleObjectives.connection()],
            initiatives: [objective],
          }),
        mission: () => Response.json({ mission: SampleMissions.running() }),
      }).event,
    );

    expect(data.mission?.status.scope.kind).toBe(shownKind);
    expect(data.coveringInitiative).toBeNull();
  });
});
