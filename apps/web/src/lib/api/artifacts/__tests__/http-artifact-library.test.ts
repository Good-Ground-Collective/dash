import { describe, expect, it } from 'vitest';
import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';
const versionId = 'd0000000-0000-4000-8000-000000000002';

const item = {
  artifactId,
  versionId,
  title: 'Settings page',
  kind: 'html',
  widths: ['wide'],
  version: 2,
  versions: 2,
  reportedAt: '2026-12-04T12:00:00.000Z',
  openComments: 1,
  thumbnails: {},
};

class RecordingFetch {
  readonly urls: string[] = [];
  readonly inits: (RequestInit | undefined)[] = [];

  constructor(private readonly response: () => Response) {}

  readonly fetch: typeof fetch = async (input, init) => {
    this.urls.push(String(input));
    this.inits.push(init);
    return this.response();
  };
}

class Clients {
  static over(recording: RecordingFetch): HttpArtifactLibrary {
    return new HttpArtifactLibrary({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });
  }
}

describe('HttpArtifactLibrary', () => {
  it('lists a page with credentials, asking only for what was given', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ artifacts: [item], next: 'abc' }),
    );

    const page = await Clients.over(recording).list({
      cursor: 'prev',
      kind: 'html',
      query: 'settings page',
      limit: undefined,
    });

    expect(recording.urls).toEqual([
      'https://api.example.test/api/artifacts?cursor=prev&kind=html&query=settings+page',
    ]);
    expect(recording.inits[0]).toMatchObject({ credentials: 'include' });
    expect(page.next).toBe('abc');
    expect(page.artifacts[0]).toMatchObject({
      title: 'Settings page',
      reportedAt: new Date('2026-12-04T12:00:00.000Z'),
    });
    expect(page.artifacts[0]?.agent).toBeUndefined();
  });

  it('asks for the plain list when nothing narrows it', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ artifacts: [], next: null }),
    );

    await Clients.over(recording).list({});

    expect(recording.urls).toEqual(['https://api.example.test/api/artifacts']);
  });

  it('reads a kind it does not know as html', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({
        artifacts: [{ ...item, kind: 'hologram' }],
        next: null,
      }),
    );

    const page = await Clients.over(recording).list({});

    expect(page.artifacts[0]?.kind).toBe('html');
  });
});

describe('HttpArtifactLibrary reading one artifact', () => {
  it('reads one artifact with its versions and open question', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({
        artifactId,
        title: 'Settings page',
        kind: 'html',
        openComments: 0,
        agent: 'juniper',
        openQuestionId: null,
        versions: [
          {
            versionId,
            version: 1,
            title: 'Settings page',
            kind: 'html',
            widths: ['wide'],
            links: { ticket: 'acme/app#11' },
            reportedAt: '2026-12-04T12:00:00.000Z',
            variants: [{ key: 'a', label: 'A', thumbnails: {} }],
          },
        ],
      }),
    );

    const found = await Clients.over(recording).find({ artifactId });

    expect(recording.urls).toEqual([
      `https://api.example.test/api/artifacts/${artifactId}`,
    ]);
    expect(found).toMatchObject({ agent: 'juniper', openQuestionId: null });
    expect(found.versions[0]?.variants).toHaveLength(1);
    expect(found.versions[0]?.links).toEqual({ ticket: 'acme/app#11' });
  });

  it('rejects with the status Mission Control refused with', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ code: 'ARTIFACT_NOT_FOUND' }, { status: 404 }),
    );

    await expect(Clients.over(recording).find({ artifactId })).rejects.toThrow(
      MissionControlError,
    );
  });
});
