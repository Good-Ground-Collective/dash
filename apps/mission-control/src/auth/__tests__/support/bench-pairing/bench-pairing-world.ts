import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import { AgentsModule } from '#src/agents/module.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { BenchPairingClient } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-client.ts';
import { BenchPairingPerson } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-person.ts';
import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';
import {
  keyRequestWireSchema,
  type PairedBench,
} from '#src/auth/contracts/bench-pairing.ts';
import type { ApiKeyScope } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { AuthModule } from '#src/auth/module.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const addressSchema = z.object({ port: z.number() });

const shownCodePattern = /^Code: (?<code>\S+)$/u;

/** A bench that has asked to pair: what it printed, the code it showed, and the key it ends up with. */
export interface StartedPairing {
  shown: string[];
  userCode: string;
  outcome: Promise<PairedBench>;
}

/**
 * Mission Control's auth and agents on a migrated Postgres of their own, listening on a local
 * port so a bench client can reach them over HTTP, with a person who signs in with a passkey in
 * a browser that talks to the same auth handler.
 */
export class BenchPairingWorld {
  readonly auth: AuthModule;
  readonly database: PostgresDatabase;
  readonly baseUrl: string;
  private readonly app: ZodFastifyInstance;

  private constructor(props: {
    auth: AuthModule;
    database: PostgresDatabase;
    app: ZodFastifyInstance;
    baseUrl: string;
  }) {
    this.auth = props.auth;
    this.database = props.database;
    this.app = props.app;
    this.baseUrl = props.baseUrl;
  }

  /** Empties the database and signs in the first person with a passkey, just now. */
  async signedInPerson(): Promise<BenchPairingPerson> {
    await this.clear();
    const browser = new PasskeyBrowser({
      identity: this.auth.identity,
      origin: passkeyWebOrigin,
    });
    const token = await this.auth.identity.issueSetupToken();
    const response = await browser.setUp({ token: token ?? '' });
    if (!response.ok) {
      throw new Error(`Setup failed: ${await response.text()}`);
    }
    return new BenchPairingPerson({ browser });
  }

  /** A bench asks to pair. Resolves once it has shown its code; `outcome` settles when it has its key or is refused. */
  async startPairing(): Promise<StartedPairing> {
    const shown: string[] = [];
    const codeShown = Promise.withResolvers<string>();
    const client = new BenchPairingClient({
      baseUrl: this.baseUrl,
      print: (line) => {
        shown.push(line);
        const code = shownCodePattern.exec(line)?.groups?.['code'];
        if (code !== undefined) {
          codeShown.resolve(code);
        }
      },
    });

    const outcome = client.pair();
    outcome.catch(codeShown.reject);
    return { shown, userCode: await codeShown.promise, outcome };
  }

  /** A bench asks for a code and goes no further, answering the code it was given. */
  async requestCode(): Promise<{ deviceCode: string; userCode: string }> {
    const client = new BenchPairingClient({
      baseUrl: this.baseUrl,
      print: () => undefined,
    });
    const { deviceCode, userCode } = await client.requestCode();
    return { deviceCode, userCode };
  }

  /** One poll of the key endpoint for `deviceCode`, answering the status. */
  async pollKey(props: { deviceCode: string }): Promise<number> {
    const response = await fetch(
      new URL('/api/auth/bench-pairing/key', this.baseUrl),
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          keyRequestWireSchema.parse({ deviceCode: props.deviceCode }),
        ),
      },
    );
    return response.status;
  }

  /** A request to an auth endpoint other than the key poll, from the same address, answering the status. */
  async readSession(): Promise<number> {
    const response = await fetch(
      new URL('/api/auth/get-session', this.baseUrl),
    );
    return response.status;
  }

  /** A bench pairs, approved by `person` as `benchId`, and answers what it printed and the key it received. */
  async pairBench(props: {
    person: BenchPairingPerson;
    benchId: string;
    harnessUpdate?: boolean;
    tasks?: boolean;
  }): Promise<{ shown: string[]; paired: PairedBench }> {
    const pairing = await this.startPairing();
    const approved = await props.person.approve({
      userCode: pairing.userCode,
      benchId: props.benchId,
      harnessUpdate: props.harnessUpdate ?? false,
      tasks: props.tasks ?? false,
    });
    if (!approved.ok) {
      throw new Error(`Approval failed: ${await approved.text()}`);
    }
    return { shown: pairing.shown, paired: await pairing.outcome };
  }

  /** Whether `key` may do `scope`, rejecting with the error that refused it. */
  async authenticate(props: {
    key: string;
    scope: ApiKeyScope;
  }): Promise<void> {
    await this.auth.serviceAccounts.authenticate({
      context: await this.auth.identity.auth.$context,
      key: props.key,
      scope: props.scope,
    });
  }

  /** Moves every session's start back, as if the sign-in happened `minutes` ago. */
  async ageSessions(props: { minutes: number }): Promise<void> {
    await this.database.orm.execute(
      sql`update session set created_at = now() - make_interval(mins => ${props.minutes})`,
    );
  }

  /** Posts a heartbeat from `reporterName` with `key`, answering the status. */
  async heartbeat(props: {
    key: string;
    reporterName: string;
  }): Promise<number> {
    const response = await fetch(
      new URL(`/api/agents/${props.reporterName}/heartbeats`, this.baseUrl),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${props.key}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(AgentHeartbeatFixtures.message({ seq: 1 })),
      },
    );
    return response.status;
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.database.close();
  }

  private async clear(): Promise<void> {
    const orm = this.database.orm;
    await orm.execute(sql`delete from device_code`);
    await orm.execute(sql`delete from agent_heartbeat`);
    await orm.execute(sql`delete from agent_session`);
    await orm.execute(sql`delete from needs_you_item`);
    await orm.execute(sql`delete from "user" where kind = 'service'`);
    await orm.execute(sql`delete from "user"`);
    await orm.execute(sql`delete from setup_token`);
  }

  /** The world once the suite has started it. */
  static required(world: BenchPairingWorld | undefined): BenchPairingWorld {
    if (world === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run pairing tests');
    }
    return world;
  }

  /** Migrates `name` on the server at `serverUrl`, creating it when it is missing, and starts Mission Control on it. `rateLimitMax` lowers how many requests one address may make to one endpoint per window; leave it out unless the test is about the limiter. */
  static async start(props: {
    serverUrl: string;
    name: string;
    rateLimitMax?: number;
  }): Promise<BenchPairingWorld> {
    const database = await BenchPairingWorld.migrated(props);
    const servicePrincipals = new DrizzleServicePrincipalRepository({
      database,
    });
    const auth = new AuthModule({
      store: new DrizzleAuthStore({ database }),
      servicePrincipalRepository: servicePrincipals,
      apiKeyPrefix: 'dash_dev_',
      secret: 'test-secret-that-is-at-least-32-characters',
      baseUrl: 'http://localhost:3000',
      webOrigin: passkeyWebOrigin,
      trustedOrigins: [passkeyWebOrigin],
      secureCookies: false,
      benchPairingPollSeconds: 1,
      rateLimitMax: props.rateLimitMax,
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [passkeyWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        auth,
        new AgentsModule({
          authentication: auth.agentAuthentication,
          identity: auth.identity,
          heartbeatRepository: new DrizzleAgentHeartbeatRepository({
            database,
          }),
          sessionRepository: new DrizzleAgentSessionRepository({ database }),
          usageRepository: new DrizzleAgentSessionUsageRepository({ database }),
          needsYouRepository: new DrizzleNeedsYouItemRepository({ database }),
          liveEvents: new InProcessLiveEvents(),
          principals: servicePrincipals,
          summaries: new RecordedSessionSummaryRequests(),
          sessionQuestions: new RecordedSessionQuestions(),
        }),
      ],
    }).build();
    await app.listen({ port: 0, host: '127.0.0.1' });

    const { port } = addressSchema.parse(app.server.address());
    return new BenchPairingWorld({
      auth,
      database,
      app,
      baseUrl: `http://127.0.0.1:${port}`,
    });
  }

  private static async migrated(props: {
    serverUrl: string;
    name: string;
  }): Promise<PostgresDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });
    await database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return database;
  }
}
