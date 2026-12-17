import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  type LibraryScenario,
  ArtifactLibrarySamples,
  type StubArtifact,
  type StubVersion,
} from '#support/artifacts/artifact-library-samples.ts';

interface StubJson {
  status: number;
  body: object;
}

const scenarioSchema = z.enum(['few', 'many', 'none', 'down']);
const detailPath = /^\/api\/artifacts\/([0-9a-f-]{36})$/u;
const scenarioPath = '/api/artifacts/__stub/library';

/** A made-up screen, drawn as a picture for a thumbnail. */
class LibraryThumbnail {
  static of(hue: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" width="240" height="180"><rect width="240" height="180" fill="#fff"/><rect x="14" y="14" width="212" height="28" rx="8" fill="${hue}"/><rect x="14" y="58" width="150" height="8" rx="4" fill="#d9cdb8"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
}

/** How the stub names the pieces of an artifact it holds. */
class LibraryNames {
  /** The id of a version, which differs for each artifact and version. */
  static versionId(artifact: StubArtifact, version: StubVersion): string {
    const { artifactId } = artifact;
    return `${artifactId.slice(0, 24)}${artifactId.slice(-6)}${String(version.version).padStart(6, '0')}`;
  }

  static reportedAt(artifact: StubArtifact): string {
    return new Date(Date.now() - artifact.minutesAgo * 60_000).toISOString();
  }

  static newest(artifact: StubArtifact): StubVersion {
    return artifact.versions.at(-1) ?? { version: 0, title: '', variants: [] };
  }
}

/**
 * Mission Control's `GET /api/artifacts` and `GET /api/artifacts/:artifactId` for `MissionControlStub`. `POST /api/artifacts/__stub/library?name=`
 * picks `few` (the default: a page with a Settings page of two versions and two variants, release notes shown by an open question, and a sketch),
 * `many` (45 reports, so the list needs a second page), `none` (nothing published) or `down` (every read answers 503).
 * The list takes `limit`, `cursor`, `kind` and `query` as Mission Control does.
 */
export class ArtifactLibraryStub {
  private scenario: LibraryScenario = 'few';

  reset(): void {
    this.scenario = 'few';
  }

  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): void {
    const reply = this.route(props);
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: { url: URL; signedIn: boolean }): StubJson {
    const { pathname, searchParams } = props.url;
    if (pathname === scenarioPath) {
      this.scenario = scenarioSchema.parse(searchParams.get('name'));
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.scenario === 'down') {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    const artifactId = detailPath.exec(pathname)?.[1];
    return artifactId === undefined
      ? this.list(searchParams)
      : this.detail(artifactId);
  }

  private list(query: URLSearchParams): StubJson {
    const kind = query.get('kind');
    const text = (query.get('query') ?? '').toLowerCase();
    const limit = Number(query.get('limit') ?? 30);
    const start = Number(query.get('cursor') ?? 0);
    const matching = ArtifactLibrarySamples.of(this.scenario).filter(
      (artifact) =>
        (kind === null || artifact.kind === kind) &&
        LibraryNames.newest(artifact).title.toLowerCase().includes(text),
    );
    const page = matching.slice(start, start + limit);
    return {
      status: 200,
      body: {
        artifacts: page.map((artifact) => ArtifactLibraryStub.item(artifact)),
        next: start + limit < matching.length ? String(start + limit) : null,
      },
    };
  }

  private detail(artifactId: string): StubJson {
    const artifact = ArtifactLibrarySamples.of(this.scenario).find(
      (candidate) => candidate.artifactId === artifactId,
    );
    if (artifact === undefined) {
      return { status: 404, body: { code: 'ARTIFACT_NOT_FOUND' } };
    }
    return {
      status: 200,
      body: {
        artifactId,
        title: LibraryNames.newest(artifact).title,
        kind: artifact.kind,
        openComments: artifact.openComments,
        agent: artifact.agent,
        openQuestionId: artifact.openQuestionId,
        versions: artifact.versions.map((version) => ({
          versionId: LibraryNames.versionId(artifact, version),
          version: version.version,
          title: version.title,
          kind: artifact.kind,
          widths: ['compact', 'wide'],
          links:
            artifact.ticket === undefined ? null : { ticket: artifact.ticket },
          reportedAt: LibraryNames.reportedAt(artifact),
          variants: version.variants.map((variant) => ({
            ...variant,
            thumbnails: { compact: LibraryThumbnail.of('#8fb8de') },
          })),
        })),
      },
    };
  }

  static serves(pathname: string): boolean {
    return (
      pathname === '/api/artifacts' ||
      pathname === scenarioPath ||
      detailPath.test(pathname)
    );
  }

  private static item(artifact: StubArtifact) {
    const newest = LibraryNames.newest(artifact);
    return {
      artifactId: artifact.artifactId,
      versionId: LibraryNames.versionId(artifact, newest),
      title: newest.title,
      kind: artifact.kind,
      widths: ['compact', 'wide'],
      version: newest.version,
      versions: artifact.versions.length,
      reportedAt: LibraryNames.reportedAt(artifact),
      openComments: artifact.openComments,
      agent: artifact.agent,
      ticket: artifact.ticket,
      thumbnails: { compact: LibraryThumbnail.of('#f2c6a0') },
    };
  }
}
