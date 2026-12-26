import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  type LibraryScenario,
  ArtifactLibrarySamples,
  libraryArtifactIds,
  type StubArtifact,
  type StubVersion,
} from '#support/artifacts/artifact-library-samples.ts';
import type { EventStreamStub } from '#support/live/event-stream-stub.ts';

interface StubJson {
  status: number;
  body: object;
}

const scenarioSchema = z.enum([
  'few',
  'many',
  'none',
  'down',
  'no-active-workspace',
]);
const detailPath = /^\/api\/artifacts\/([0-9a-f-]{36})$/u;
const scenarioPath = '/api/artifacts/__stub/library';
const acceptPath = '/api/artifacts/__stub/accept';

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
    return (
      artifact.reportedAt ??
      new Date(Date.now() - artifact.minutesAgo * 60_000).toISOString()
    );
  }

  static newest(artifact: StubArtifact): StubVersion {
    return artifact.versions.at(-1) ?? { version: 0, title: '', variants: [] };
  }
}

/**
 * Mission Control's `GET /api/artifacts` and `GET /api/artifacts/:artifactId` for `MissionControlStub`. `POST /api/artifacts/__stub/library?name=`
 * picks `few` (the default: a page with a Settings page of two versions and two variants, release notes shown by an open question, and a sketch),
 * `many` (45 reports, so the list needs a second page), `none` (nothing published), `down` (every read answers 503) or `no-active-workspace` (every read answers 409).
 * Each `…/__stub/accept` accepts one more one-variant version of the Settings page, the third and then on, and says so on `/events`.
 * The list takes `limit`, `cursor`, `kind`, `query` and `taskId` as Mission Control does. A library is nobody's chat until `…/library?name=few&task=<id>` names the task whose agent published it, and a `taskId` that is not that one lists nothing; with a task named, the library also holds the mockups a question shows. `…&asked=0` has no question show any artifact, and `…&mockupsAt=<time>` has the mockups published then.
 */
export class ArtifactLibraryStub {
  private scenario: LibraryScenario = 'few';
  /** The task whose agent the library's artifacts belong to, once `POST …/library?task=` names one. */
  private chatTaskId: string | null = null;
  private asked = true;
  private mockupsAt: string | null = null;
  private acceptedCount = 0;
  private readonly events: EventStreamStub;

  constructor(props: { events: EventStreamStub }) {
    this.events = props.events;
  }

  reset(): void {
    this.scenario = 'few';
    this.chatTaskId = null;
    this.asked = true;
    this.mockupsAt = null;
    this.acceptedCount = 0;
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
      this.chatTaskId = searchParams.get('task');
      this.asked = searchParams.get('asked') !== '0';
      this.mockupsAt = searchParams.get('mockupsAt');
      this.acceptedCount = 0;
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (pathname === acceptPath) {
      return this.accept();
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.scenario === 'no-active-workspace') {
      return { status: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } };
    }
    if (this.scenario === 'down') {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    const artifactId = detailPath.exec(pathname)?.[1];
    return artifactId === undefined
      ? this.list(searchParams)
      : this.detail(artifactId);
  }

  private accept(): StubJson {
    this.acceptedCount += 1;
    this.events.publish({
      type: 'artifact.version-accepted',
      data: { artifactId: libraryArtifactIds.settings },
    });
    return { status: 200, body: { accepted: true } };
  }

  private revised(artifact: StubArtifact): StubArtifact {
    if (
      this.acceptedCount === 0 ||
      artifact.artifactId !== libraryArtifactIds.settings
    ) {
      return artifact;
    }
    const held = LibraryNames.newest(artifact).version;
    const accepted = Array.from({ length: this.acceptedCount }, (_, index) => ({
      version: held + index + 1,
      title: 'Settings page',
      variants: [{ key: 'a', label: 'Dense table' }],
    }));
    return { ...artifact, versions: [...artifact.versions, ...accepted] };
  }

  /** What the library holds: the chat's artifacts too once a task is named, so the global list shows them as well. */
  private held(): StubArtifact[] {
    return this.chatTaskId !== null && this.scenario === 'few'
      ? ArtifactLibrarySamples.chat().map((artifact) => this.placed(artifact))
      : ArtifactLibrarySamples.of(this.scenario).map((artifact) =>
          this.revised(artifact),
        );
  }

  private placed(artifact: StubArtifact): StubArtifact {
    return this.mockupsAt !== null &&
      artifact.artifactId === libraryArtifactIds.mockups
      ? { ...artifact, reportedAt: this.mockupsAt }
      : artifact;
  }

  private list(query: URLSearchParams): StubJson {
    const kind = query.get('kind');
    const text = (query.get('query') ?? '').toLowerCase();
    const limit = Number(query.get('limit') ?? 30);
    const start = Number(query.get('cursor') ?? 0);
    const taskId = query.get('taskId');
    const matching = this.held().filter(
      (artifact) =>
        (taskId === null || taskId === this.chatTaskId) &&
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
    const artifact = this.held().find(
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
        openQuestionId: this.asked ? artifact.openQuestionId : null,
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
      pathname === acceptPath ||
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
