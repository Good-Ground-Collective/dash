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
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const responseBodySchema = z.json();

const artifactOriginHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** The version the harness holds, accepted, and a version it does not. */
export const servedVersionId = ArtifactFixtures.envelope(1);

/** An answer from Mission Control. */
export interface OriginResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with the artifact origin route over in-memory versions, holding one accepted version of the first principal's artifact. */
export class ArtifactOriginHarness {
  readonly accounts: ServiceAccountHarness;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof artifactOriginHarnessPropsSchema>) {
    const parsed = artifactOriginHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** The `Authorization` header of a new key whose account holds `scopes`. */
  async authorizationFor(scopes: NewServiceAccount['scopes']): Promise<string> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account: {
        kind: 'agent',
        name: 'Artifact origin',
        agentName: `origin-${scopes.join('-').replace(/\W/gu, '')}`,
        description: 'Serves artifacts',
        scopes,
      },
    });
    return `Bearer ${created.apiKey.secret}`;
  }

  async version(props: {
    versionId: string;
    authorization?: string;
  }): Promise<OriginResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: `/api/artifact-origin/versions/${props.versionId}`,
      headers:
        props.authorization === undefined
          ? {}
          : { authorization: props.authorization },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ArtifactOriginHarness> {
    const accounts = new ServiceAccountHarness();
    const cookie = await accounts.signIn({ email: 'ada@example.com' });
    const versions = new InMemoryArtifactOriginVersions();
    versions.accept({
      versionId: servedVersionId,
      principalId: artifactPrincipals.first,
      kind: 'html',
      variants: ArtifactFixtures.version(servedVersionId).variants,
    });
    const artifacts = new InMemoryArtifacts();
    const comments = new InMemoryArtifactComments({ artifacts });
    const app = await new HttpServer({
      config: {
        corsOrigins: [],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new ArtifactsModule({
          objects: new InMemoryArtifactObjects(),
          artifacts,
          renders: new InMemoryArtifactRenders({ artifacts }),
          comments,
          commenting: new PublishingArtifactCommenting({
            comments,
            liveEvents: new InProcessLiveEvents(),
            workspaces: accounts.workspaces,
          }),
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          authentication: accounts.auth.agentAuthentication,
          originVersions: versions,
          library: new InMemoryArtifactLibrary({ artifacts }),
          store: null,
          origin: null,
        }),
      ],
    }).build();
    return new ArtifactOriginHarness({ accounts, app, cookie });
  }
}
