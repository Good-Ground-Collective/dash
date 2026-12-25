import { z } from 'zod';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryArtifactComments } from '#src/artifacts/__tests__/support/in-memory-artifact-comments.ts';
import { InMemoryArtifactLibrary } from '#src/artifacts/__tests__/support/library/in-memory-artifact-library.ts';
import { InMemoryArtifactObjects } from '#src/artifacts/__tests__/support/in-memory-artifact-objects.ts';
import { InMemoryArtifactOriginVersions } from '#src/artifacts/__tests__/support/in-memory-artifact-origin-versions.ts';
import { InMemoryArtifactRenders } from '#src/artifacts/__tests__/support/in-memory-artifact-renders.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { PublishingArtifactCommenting } from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const responseBodySchema = z.json();
const commentIdSchema = z.object({ id: z.uuid() });
const commentListSchema = z.object({ comments: z.array(z.json()) });

const artifactCommentsHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  artifacts: z.instanceof(InMemoryArtifacts),
  comments: z.instanceof(InMemoryArtifactComments),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
  colleagueCookie: z.string().min(1),
  otherCookie: z.string().min(1),
});

/** A JSON answer from Mission Control. */
export interface CommentsResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with the artifact routes over in-memory records. Ada, signed in, owns the agent that published two artifacts in the workspace she shares with Linus, and Grace's agent published one in another workspace. */
export class ArtifactCommentsHarness {
  readonly accounts: ServiceAccountHarness;
  readonly artifacts: InMemoryArtifacts;
  readonly comments: InMemoryArtifactComments;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  readonly colleagueCookie: string;
  readonly otherCookie: string;
  readonly artifactId = ArtifactFixtures.ARTIFACT_ID;
  readonly graceArtifactId = ArtifactFixtures.OTHER_ARTIFACT_ID;
  readonly documentArtifactId = ArtifactFixtures.DOCUMENT_ARTIFACT_ID;

  private constructor(
    props: z.input<typeof artifactCommentsHarnessPropsSchema>,
  ) {
    const parsed = artifactCommentsHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.artifacts = parsed.artifacts;
    this.comments = parsed.comments;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
    this.colleagueCookie = parsed.colleagueCookie;
    this.otherCookie = parsed.otherCookie;
  }

  get adaId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** The id of Ada's colleague in the founding workspace, who owns none of the agents. */
  get linusId(): string {
    return this.accounts.personIdOf({ email: 'linus@example.com' });
  }

  /** Sends a request as Ada from the web origin, with `headers` laid over those and any left `undefined` removed. */
  async send(props: {
    method: 'GET' | 'POST';
    path: string;
    payload?: unknown;
    headers?: Record<string, string | undefined>;
  }): Promise<CommentsResponse> {
    const headers = new Headers({ cookie: this.cookie });
    if (props.method === 'POST') {
      headers.set('content-type', 'application/json');
      headers.set('origin', harnessWebOrigin);
    }
    for (const [name, value] of Object.entries(props.headers ?? {})) {
      if (value === undefined) {
        headers.delete(name);
      } else {
        headers.set(name, value);
      }
    }

    const response = await this.app.inject({
      method: props.method,
      url: props.path,
      headers: Object.fromEntries(headers),
      payload: props.payload === undefined ? '' : JSON.stringify(props.payload),
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** The path of an artifact's comments. */
  commentsPath(artifactId: string): string {
    return `/api/artifacts/${artifactId}/comments`;
  }

  /** Posts a comment on Ada's artifact as Ada, on version 1, and answers its id. */
  async postComment(body: string): Promise<string> {
    const response = await this.send({
      method: 'POST',
      path: this.commentsPath(this.artifactId),
      payload: { version: 1, body },
    });
    return commentIdSchema.parse(response.body).id;
  }

  /** How many comments Ada's artifact has. */
  async commentCount(): Promise<number> {
    const response = await this.send({
      method: 'GET',
      path: this.commentsPath(this.artifactId),
    });
    return commentListSchema.parse(response.body).comments.length;
  }

  /** The events of `type` published so far. */
  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ArtifactCommentsHarness> {
    const accounts = new ServiceAccountHarness();
    const cookie = await accounts.signIn({ email: 'ada@example.com' });
    const colleagueCookie = await accounts.signIn({
      email: 'linus@example.com',
    });
    const otherCookie = await accounts.memberOfAnotherWorkspace();
    const ada = accounts.personIdOf({ email: 'ada@example.com' });
    const linus = accounts.personIdOf({ email: 'linus@example.com' });
    const grace = accounts.personIdOf({ email: 'grace@example.com' });
    const artifacts = new InMemoryArtifacts();
    const comments = new InMemoryArtifactComments({
      artifacts,
      authors: { [ada]: 'Ada', [linus]: 'Linus', [grace]: 'Grace' },
    });
    const [graceWorkspace] = await accounts.workspaces.listForPerson({
      userId: grace,
    });
    await ArtifactCommentsHarness.seed({
      artifacts,
      otherWorkspaceId: z.string().parse(graceWorkspace?.id),
    });

    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    return new ArtifactCommentsHarness({
      accounts,
      artifacts,
      comments,
      published,
      app: await ArtifactCommentsHarness.serve({
        accounts,
        artifacts,
        comments,
        liveEvents,
        owners: {
          [artifactPrincipals.first]: ada,
          [artifactPrincipals.second]: grace,
        },
      }),
      cookie,
      colleagueCookie,
      otherCookie,
    });
  }

  private static async seed(props: {
    artifacts: InMemoryArtifacts;
    otherWorkspaceId: string;
  }): Promise<void> {
    const { artifacts } = props;
    await artifacts.recordVersion(
      ArtifactFixtures.version(ArtifactFixtures.envelope(1)),
    );
    await artifacts.recordVersion(
      ArtifactFixtures.version(ArtifactFixtures.envelope(2), {
        principalId: artifactPrincipals.second,
        workspaceId: props.otherWorkspaceId,
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
      }),
    );
    await artifacts.recordVersion(
      ArtifactFixtures.version(ArtifactFixtures.envelope(3), {
        artifactId: ArtifactFixtures.DOCUMENT_ARTIFACT_ID,
        kind: 'document',
      }),
    );
  }

  private static async serve(props: {
    accounts: ServiceAccountHarness;
    artifacts: InMemoryArtifacts;
    comments: InMemoryArtifactComments;
    liveEvents: InProcessLiveEvents;
    owners: Record<string, string>;
  }): Promise<ZodFastifyInstance> {
    const { accounts, artifacts, comments, liveEvents, owners } = props;
    return new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new ArtifactsModule({
          authentication: accounts.auth.agentAuthentication,
          objects: new InMemoryArtifactObjects(),
          artifacts,
          renders: new InMemoryArtifactRenders({ artifacts }),
          comments,
          commenting: new PublishingArtifactCommenting({
            comments,
            liveEvents,
            workspaces: accounts.workspaces,
          }),
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          originVersions: new InMemoryArtifactOriginVersions(),
          library: new InMemoryArtifactLibrary({ artifacts, owners }),
          store: null,
          origin: null,
        }),
      ],
    }).build();
  }
}
