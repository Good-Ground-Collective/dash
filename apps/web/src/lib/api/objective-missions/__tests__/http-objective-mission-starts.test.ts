import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';

const chat = {
  threadId: 'd0000000-0000-4000-8000-000000000001',
  taskId: 'd0000000-0000-4000-8000-000000000002',
};
const request = {
  agentId: 'a0000000-0000-4000-8000-000000000001',
  repository: 'orchard/sync',
};

describe('HttpObjectiveMissionStarts.prepare', () => {
  it.each([
    { title: 'a chat it started', status: 201 },
    { title: 'the chat already open', status: 200 },
  ])('answers with $title', async ({ status }) => {
    const sent: { url: string; body: unknown }[] = [];
    const starts = new HttpObjectiveMissionStarts({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        sent.push({
          url: String(input),
          body: JSON.parse(String(init?.body)),
        });
        return Response.json(chat, { status });
      },
    });

    await expect(starts.prepare({ id: 'E_1', request })).resolves.toEqual(chat);
    expect(sent).toEqual([
      {
        url: 'https://api.example.test/objectives/E_1/mission/prepare',
        body: request,
      },
    ]);
  });

  it('rejects with Mission Control’s code', async () => {
    const starts = new HttpObjectiveMissionStarts({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json({ code: 'BENCH_NOT_FOUND' }, { status: 404 }),
    });

    const refused = starts.prepare({ id: 'E_1', request });

    await expect(refused).rejects.toBeInstanceOf(MissionControlError);
    await expect(refused).rejects.toMatchObject({
      status: 404,
      code: 'BENCH_NOT_FOUND',
    });
  });
});

describe('HttpObjectiveMissionStarts.missionReadiness', () => {
  it.each([
    {
      title: 'with the picked repository',
      repository: 'orchard/sync',
      search: '?agentId=goodie&repository=orchard%2Fsync&ticketsInFlight=2',
    },
    {
      title: 'with no repository picked',
      repository: undefined,
      search: '?agentId=goodie&ticketsInFlight=2',
    },
  ])('asks $title', async ({ repository, search }) => {
    const asked: string[] = [];
    const starts = new HttpObjectiveMissionStarts({
      baseUrl: 'https://api.example.test',
      fetch: async (input) => {
        asked.push(new URL(String(input)).search);
        return Response.json({ ready: true, checks: [] });
      },
    });

    await starts.missionReadiness({
      id: 'E_1',
      query: { agentId: 'goodie', repository, ticketsInFlight: 2 },
    });

    expect(asked).toEqual([search]);
  });
});
