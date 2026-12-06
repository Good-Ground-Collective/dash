import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import {
  MissionControlObjectiveDetailLoader,
  type ObjectiveDetailPageEvent,
} from '#lib/server/objectives/objective-detail-loader.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';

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

class DetailVisit {
  readonly queries: string[] = [];

  constructor(
    private readonly props: {
      id: string;
      viewer: Viewer | null;
      answer?: () => Response;
    },
  ) {}

  get event(): ObjectiveDetailPageEvent {
    return {
      url: new URL(`http://localhost/objectives/${this.props.id}`),
      params: { id: this.props.id },
      parent: async () => ({ viewer: this.props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const url = new URL(String(input));
        this.queries.push(`${url.pathname}${url.search}`);
        return (
          this.props.answer ??
          (() => Response.json(SampleObjectives.objectives()))
        )();
      },
    };
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlObjectiveDetailLoader', () => {
  it('finds an initiative among every objective, whatever its status', async () => {
    const visit = new DetailVisit({ id: 'PVT_1', viewer: ada });

    const data = await loader.load(visit.event);

    expect(data.detail.status).toBe('loaded');
    expect(
      data.detail.status === 'loaded' ? data.detail.objective.id : null,
    ).toBe('PVT_1');
    expect(visit.queries).toEqual([
      '/objectives?status=active%2Cparked%2Cdone',
    ]);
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

    expect(data).toEqual({ detail: { status: 'failed' } });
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
