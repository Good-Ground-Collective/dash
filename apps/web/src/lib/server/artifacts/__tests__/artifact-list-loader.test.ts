import { describe, expect, it } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import {
  type ArtifactListPageEvent,
  MissionControlArtifactListLoader,
} from '#lib/server/artifacts/artifact-list-loader.ts';
import { RedirectCatcher } from '#lib/server/__tests__/support/redirect-catcher.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const item = {
  artifactId: 'd0000000-0000-4000-8000-000000000001',
  versionId: 'd0000000-0000-4000-8000-000000000002',
  title: 'Settings page',
  kind: 'html',
  widths: ['wide'],
  version: 1,
  versions: 1,
  reportedAt: '2026-12-04T12:00:00.000Z',
  openComments: 0,
  thumbnails: {},
};

const loader = new MissionControlArtifactListLoader({
  apiBaseUrl: 'https://api.example.test',
});

class ListVisit {
  readonly requested: string[] = [];

  constructor(
    private readonly props: {
      address?: string;
      viewer: Viewer | null;
      answer?: () => Response;
    },
  ) {}

  get event(): ArtifactListPageEvent {
    return {
      url: new URL(this.props.address ?? '/artifacts', 'http://dash.test'),
      parent: async () => ({ viewer: this.props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const url = new URL(String(input));
        this.requested.push(`${url.pathname}${url.search}`);
        return (
          this.props.answer ??
          (() => Response.json({ artifacts: [item], next: 'more' }))
        )();
      },
    };
  }
}

describe('MissionControlArtifactListLoader', () => {
  it('sends a signed-out visitor to sign-in and back to the address they asked for', async () => {
    const visit = new ListVisit({
      viewer: null,
      address: '/artifacts?kind=document',
    });

    const location = await RedirectCatcher.location(loader.load(visit.event));

    expect(location).toBe(
      `/sign-in?returnTo=${encodeURIComponent('/artifacts?kind=document')}`,
    );
    expect(visit.requested).toEqual([]);
  });

  it('loads the first page, newest first, and reports where the next starts', async () => {
    const visit = new ListVisit({ viewer: ada });

    const data = await loader.load(visit.event);

    expect(visit.requested).toEqual(['/api/artifacts']);
    expect(data.filter).toEqual({ kind: null, query: '' });
    expect(data.list).toMatchObject({
      status: 'loaded',
      page: { artifacts: [{ title: 'Settings page' }], next: 'more' },
    });
  });

  it('asks Mission Control for the kind and title the address names', async () => {
    const visit = new ListVisit({
      viewer: ada,
      address: '/artifacts?kind=document&query=login',
    });

    const data = await loader.load(visit.event);

    expect(visit.requested).toEqual([
      '/api/artifacts?kind=document&query=login',
    ]);
    expect(data.filter).toEqual({ kind: 'document', query: 'login' });
  });

  it('says it failed, and keeps the page, when Mission Control is down', async () => {
    const visit = new ListVisit({
      viewer: ada,
      answer: () => new Response('down', { status: 503 }),
    });

    const data = await loader.load(visit.event);

    expect(data.list).toEqual({ status: 'failed' });
  });

  it('sends a visitor whose session Mission Control no longer knows to sign-in', async () => {
    const visit = new ListVisit({
      viewer: ada,
      answer: () => Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }),
    });

    const location = await RedirectCatcher.location(loader.load(visit.event));

    expect(location).toBe(
      `/sign-in?returnTo=${encodeURIComponent('/artifacts')}`,
    );
  });
});

describe('MissionControlArtifactListLoader without a workspace', () => {
  it('says there is no active workspace, and never redirects a signed-in person who has none', async () => {
    const visit = new ListVisit({
      viewer: ada,
      answer: () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    });

    const data = await loader.load(visit.event);

    expect(data.list).toEqual({ status: 'no-active-workspace' });
  });
});
