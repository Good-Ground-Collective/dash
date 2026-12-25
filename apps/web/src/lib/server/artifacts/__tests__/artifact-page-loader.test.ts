import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import {
  type ArtifactPageEvent,
  MissionControlArtifactPageLoader,
} from '#lib/server/artifacts/artifact-page-loader.ts';
import { RedirectCatcher } from '#lib/server/__tests__/support/redirect-catcher.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const artifactId = 'd0000000-0000-4000-8000-000000000001';
const versionId = 'd0000000-0000-4000-8000-000000000002';

const detail = {
  artifactId,
  title: 'Settings page',
  kind: 'html',
  openComments: 1,
  agent: 'juniper',
  openQuestionId: null,
  versions: [
    {
      versionId,
      version: 1,
      title: 'Settings page',
      kind: 'html',
      widths: ['wide'],
      links: null,
      reportedAt: '2026-12-04T12:00:00.000Z',
      variants: [{ key: 'a', label: 'A', thumbnails: {} }],
    },
  ],
};

const comment = {
  id: 'f0000000-0000-4000-8000-000000000001',
  artifactId,
  version: 1,
  variantKey: null,
  authorUserId: 'a0000000-0000-4000-8000-000000000001',
  authorName: 'Ada',
  body: 'Tighten the rows.',
  anchor: null,
  textAnchor: null,
  number: 1,
  status: 'open',
  addressedInVersion: null,
  createdAt: '2026-12-04T12:00:00.000Z',
  updatedAt: '2026-12-04T12:00:00.000Z',
};

const loader = new MissionControlArtifactPageLoader({
  apiBaseUrl: 'https://api.example.test',
});

class ArtifactVisit {
  readonly paths: string[] = [];

  constructor(
    private readonly props: {
      id?: string;
      viewer: Viewer | null;
      artifact?: () => Response;
      comments?: () => Response;
    },
  ) {}

  get event(): ArtifactPageEvent {
    const id = this.props.id ?? artifactId;
    return {
      url: new URL(`http://dash.test/artifacts/${id}`),
      params: { id },
      parent: async () => ({ viewer: this.props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const { pathname } = new URL(String(input));
        this.paths.push(pathname);
        if (pathname === `/api/artifacts/${id}`) {
          return (this.props.artifact ?? (() => Response.json(detail)))();
        }
        return (
          this.props.comments ?? (() => Response.json({ comments: [comment] }))
        )();
      },
    };
  }
}

class HttpStatus {
  static async of(load: Promise<unknown>): Promise<number | null> {
    try {
      await load;
      return null;
    } catch (thrown) {
      return isHttpError(thrown) ? thrown.status : null;
    }
  }
}

describe('MissionControlArtifactPageLoader', () => {
  it('sends a signed-out visitor to sign-in and back to the artifact afterwards', async () => {
    const visit = new ArtifactVisit({ viewer: null });

    const location = await RedirectCatcher.location(loader.load(visit.event));

    expect(location).toBe(
      `/sign-in?returnTo=${encodeURIComponent(`/artifacts/${artifactId}`)}`,
    );
    expect(visit.paths).toEqual([]);
  });

  it('loads the artifact with its comments, whether or not a question shows it', async () => {
    const visit = new ArtifactVisit({ viewer: ada });

    const data = await loader.load(visit.event);

    expect(data.state).toMatchObject({
      status: 'loaded',
      artifact: { title: 'Settings page', openQuestionId: null },
      comments: [{ body: 'Tighten the rows.' }],
    });
  });

  it('still shows the artifact when its comments cannot be read, and says so with null', async () => {
    const visit = new ArtifactVisit({
      viewer: ada,
      comments: () => new Response('down', { status: 503 }),
    });

    const data = await loader.load(visit.event);

    expect(data.state).toMatchObject({ status: 'loaded', comments: null });
  });

  it('answers 404 for an artifact of another workspace, and for an id that is no UUID without asking', async () => {
    const missing = new ArtifactVisit({
      viewer: ada,
      artifact: () =>
        Response.json({ code: 'ARTIFACT_NOT_FOUND' }, { status: 404 }),
    });
    const nonsense = new ArtifactVisit({ viewer: ada, id: 'nonsense' });

    expect(await HttpStatus.of(loader.load(missing.event))).toBe(404);
    expect(await HttpStatus.of(loader.load(nonsense.event))).toBe(404);
    expect(nonsense.paths).toEqual([]);
  });

  it('says there is no active workspace, and never redirects a signed-in person who has none', async () => {
    const refusal = () =>
      Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 });
    const visit = new ArtifactVisit({
      viewer: ada,
      artifact: refusal,
      comments: refusal,
    });

    const data = await loader.load(visit.event);

    expect(data.state).toEqual({ status: 'no-active-workspace' });
  });

  it('says it failed when Mission Control is down', async () => {
    const visit = new ArtifactVisit({
      viewer: ada,
      artifact: () => new Response('down', { status: 503 }),
    });

    const data = await loader.load(visit.event);

    expect(data.state).toEqual({ status: 'failed' });
  });
});
