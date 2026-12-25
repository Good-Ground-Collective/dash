import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { InMemoryArtifactOriginVersions } from '#src/artifacts/__tests__/support/in-memory-artifact-origin-versions.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { PublishingArtifactCommenting } from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const servedDatabaseArtifactsPropsSchema = z.object({
  database: z.custom<ArtifactsDatabase>(),
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  cookies: z.object({
    ada: z.string(),
    linus: z.string(),
    grace: z.string(),
  }),
});

/**
 * The artifacts module over the Postgres repositories, holding one accepted artifact of the
 * founding workspace. Ada and Linus are members of it and Grace of another; their sessions and
 * memberships are in memory, under the same ids as their `user` and `workspace` rows.
 */
export class ServedDatabaseArtifacts {
  readonly database: ArtifactsDatabase;
  readonly accounts: ServiceAccountHarness;
  readonly published: LiveEvent[];
  readonly cookies: { ada: string; linus: string; grace: string };
  private readonly app: ZodFastifyInstance;

  private constructor(
    props: z.input<typeof servedDatabaseArtifactsPropsSchema>,
  ) {
    const parsed = servedDatabaseArtifactsPropsSchema.parse(props);
    this.database = parsed.database;
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.published = parsed.published;
    this.cookies = parsed.cookies;
  }

  personId(name: 'ada' | 'linus' | 'grace'): string {
    return this.accounts.personIdOf({ email: `${name}@example.com` });
  }

  async send(props: {
    cookie: string;
    path: string;
    payload?: object;
  }): Promise<{ statusCode: number; body: unknown }> {
    const response = await this.app.inject({
      method: props.payload === undefined ? 'GET' : 'POST',
      url: props.path,
      headers:
        props.payload === undefined
          ? { cookie: props.cookie }
          : {
              cookie: props.cookie,
              origin: harnessWebOrigin,
              'content-type': 'application/json',
            },
      payload: props.payload === undefined ? '' : JSON.stringify(props.payload),
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(
    database: ArtifactsDatabase,
  ): Promise<ServedDatabaseArtifacts> {
    const accounts = new ServiceAccountHarness();
    const cookies = {
      ada: await accounts.signIn({ email: 'ada@example.com' }),
      linus: await accounts.signIn({ email: 'linus@example.com' }),
      grace: await accounts.memberOfAnotherWorkspace(),
    };
    await ServedDatabaseArtifacts.store({ database, accounts });
    const versionId = randomUUID();
    await database.artifacts.recordVersion(ArtifactFixtures.version(versionId));
    await database.artifacts.markAccepted({ versionId });

    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    return new ServedDatabaseArtifacts({
      database,
      accounts,
      published,
      cookies,
      app: await ServedDatabaseArtifacts.serve({
        database,
        accounts,
        liveEvents,
      }),
    });
  }

  /** Writes the rows the harness's people and Grace's workspace need for the foreign keys. */
  private static async store(props: {
    database: ArtifactsDatabase;
    accounts: ServiceAccountHarness;
  }): Promise<void> {
    const { orm } = props.database.database;
    await orm.insert(userTable).values(
      props.accounts.tables.user.map(({ id }) => ({
        id,
        name: id,
        email: `member-${id}@example.com`,
      })),
    );
    await orm
      .insert(workspaceTable)
      .values(
        props.accounts.tables.workspace.map(({ id, name }) => ({ id, name })),
      )
      .onConflictDoNothing();
  }

  private static async serve(props: {
    database: ArtifactsDatabase;
    accounts: ServiceAccountHarness;
    liveEvents: InProcessLiveEvents;
  }): Promise<ZodFastifyInstance> {
    const { database, accounts, liveEvents } = props;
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
          objects: database.objects,
          artifacts: database.artifacts,
          renders: database.renders,
          comments: database.comments,
          commenting: new PublishingArtifactCommenting({
            comments: database.comments,
            liveEvents,
            workspaces: accounts.workspaces,
          }),
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          originVersions: new InMemoryArtifactOriginVersions(),
          library: database.library,
          store: null,
          origin: null,
        }),
      ],
    }).build();
  }
}
