import { z } from 'zod';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactLinks } from '#src/artifacts/contracts/artifact-records.ts';
import { InMemoryArtifactComments } from '#src/artifacts/__tests__/support/in-memory-artifact-comments.ts';
import { InMemoryArtifactObjects } from '#src/artifacts/__tests__/support/in-memory-artifact-objects.ts';
import { InMemoryArtifactOriginVersions } from '#src/artifacts/__tests__/support/in-memory-artifact-origin-versions.ts';
import { InMemoryArtifactRenders } from '#src/artifacts/__tests__/support/in-memory-artifact-renders.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { InMemoryArtifactLibrary } from '#src/artifacts/__tests__/support/library/in-memory-artifact-library.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { PublishingArtifactCommenting } from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const responseBodySchema = z.json();

const artifactLibraryHarnessPropsSchema = z.object({
  artifacts: z.instanceof(InMemoryArtifacts),
  renders: z.instanceof(InMemoryArtifactRenders),
  comments: z.instanceof(InMemoryArtifactComments),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
  adaId: z.string().min(1),
  otherWorkspaceId: z.string().min(1),
});

/** A task of Ada's, and the agent session that task's chat runs. */
export const chatTaskId = '20000000-0000-4000-8000-000000000001';
export const elsewhereTaskId = '20000000-0000-4000-8000-000000000002';
export const chatSessionId = 'session-of-the-chat';

/** A JSON answer from Mission Control. */
export interface LibraryResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with the artifact library routes over in-memory records: Ada, signed in, owns the first agent, and Grace owns the second, in another workspace. */
export class ArtifactLibraryHarness {
  readonly artifacts: InMemoryArtifacts;
  readonly renders: InMemoryArtifactRenders;
  readonly comments: InMemoryArtifactComments;
  readonly app: ZodFastifyInstance;
  readonly adaId: string;
  private readonly cookie: string;
  private readonly otherWorkspaceId: string;

  private constructor(
    props: z.input<typeof artifactLibraryHarnessPropsSchema>,
  ) {
    const parsed = artifactLibraryHarnessPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.renders = parsed.renders;
    this.comments = parsed.comments;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
    this.adaId = parsed.adaId;
    this.otherWorkspaceId = parsed.otherWorkspaceId;
  }

  /** Reads `path` as Ada, or with no session when `signedIn` is false. */
  async get(path: string, signedIn = true): Promise<LibraryResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: path,
      headers: signedIn ? { cookie: this.cookie } : {},
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Reports and accepts a version of `artifactId` from `principalId`'s agent, enveloped as `n`. */
  async accept(props: {
    n: number;
    artifactId: string;
    principalId?: string;
    version?: number;
    title?: string;
    links?: ArtifactLinks;
    at?: Date;
    sessionId?: string;
  }): Promise<void> {
    const { n, at, ...rest } = props;
    await this.artifacts.recordVersion(
      ArtifactFixtures.version(ArtifactFixtures.envelope(n), {
        principalId: artifactPrincipals.first,
        workspaceId:
          props.principalId === artifactPrincipals.second
            ? this.otherWorkspaceId
            : foundingWorkspaceId,
        ...rest,
      }),
    );
    await this.artifacts.markAccepted({
      versionId: ArtifactFixtures.envelope(n),
    });
    if (at !== undefined) {
      this.artifacts.stampVersion(ArtifactFixtures.envelope(n), at);
    }
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ArtifactLibraryHarness> {
    const accounts = new ServiceAccountHarness();
    const cookie = await accounts.signIn({ email: 'ada@example.com' });
    await accounts.memberOfAnotherWorkspace();
    const ada = accounts.personIdOf({ email: 'ada@example.com' });
    const grace = accounts.personIdOf({ email: 'grace@example.com' });

    const [graceWorkspace] = await accounts.workspaces.listForPerson({
      userId: grace,
    });
    const artifacts = new InMemoryArtifacts();
    const renders = new InMemoryArtifactRenders({ artifacts });
    artifacts.readRendersFrom(renders);
    const comments = new InMemoryArtifactComments({
      artifacts,
      authors: { [ada]: 'Ada', [grace]: 'Grace' },
    });
    const app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [
        accounts.auth,
        new ArtifactsModule({
          authentication: accounts.auth.agentAuthentication,
          objects: new InMemoryArtifactObjects(),
          artifacts,
          renders,
          comments,
          commenting: new PublishingArtifactCommenting({
            comments,
            liveEvents: new InProcessLiveEvents(),
            workspaces: accounts.workspaces,
          }),
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          originVersions: new InMemoryArtifactOriginVersions(),
          library: new InMemoryArtifactLibrary({
            artifacts,
            owners: {
              [artifactPrincipals.first]: ada,
              [artifactPrincipals.second]: grace,
            },
            ...ArtifactLibraryHarness.chats(
              z.string().parse(graceWorkspace?.id),
            ),
          }),
          store: null,
          origin: 'https://artifacts.test',
        }),
      ],
    }).build();
    return new ArtifactLibraryHarness({
      artifacts,
      renders,
      comments,
      app,
      cookie,
      adaId: ada,
      otherWorkspaceId: z.string().parse(graceWorkspace?.id),
    });
  }

  /** The chat the library can be narrowed to, and one in another workspace that shares its agent session. */
  private static chats(otherWorkspaceId: string) {
    return {
      taskSessions: {
        [chatTaskId]: chatSessionId,
        [elsewhereTaskId]: chatSessionId,
      },
      taskWorkspaces: { [elsewhereTaskId]: otherWorkspaceId },
    };
  }
}
