import type { LightMyRequestResponse } from 'fastify';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { InMemoryBenchCommands } from '#src/benches/__tests__/support/in-memory-bench-commands.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { InMemoryPersonalBenchRepository } from '#src/benches/__tests__/support/in-memory-personal-benches.ts';
import { BenchesModule } from '#src/benches/module.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

const responseBodySchema = z.record(z.string(), z.json());

const benchesHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  records: z.instanceof(InMemoryBenchRecords),
  published: z
    .custom<LiveEvent[]>((value) => Array.isArray(value))
    .describe('The array live events are pushed into, kept by reference.'),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

export interface BenchesResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with auth and benches over in-memory records, a signed-in owner, and the live events it published. */
export class BenchesHarness {
  readonly accounts: ServiceAccountHarness;
  readonly records: InMemoryBenchRecords;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof benchesHarnessPropsSchema>) {
    const parsed = benchesHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.records = parsed.records;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Creates a service account in the workspace of `cookie`'s session, the owner's unless given, and answers the `Authorization` header its key reports with. A bench account is also made known to the records. */
  async authorizationFor(
    account: NewServiceAccount,
    cookie: string = this.cookie,
  ): Promise<string> {
    const { secret } = await this.createAccount({ account, cookie });
    return `Bearer ${secret}`;
  }

  /** As `authorizationFor`, for a bench paired with the harness update permission. The account's first key predates that permission, so the header carries a key issued after the scopes are widened. */
  async harnessUpdatingAuthorizationFor(
    account: NewServiceAccount,
    cookie: string = this.cookie,
  ): Promise<string> {
    const { id, workspaceId } = await this.createAccount({ account, cookie });

    await this.accounts.repository.updateScopes({
      id,
      scopes: apiKeyScopes.forPairedBench({
        harnessUpdate: true,
        tasks: false,
      }),
    });

    const { secret } = await this.accounts.auth.serviceAccounts.issueKey({
      context: await this.accounts.auth.identity.auth.$context,
      workspaceId,
      input: { serviceAccountId: id },
    });
    return `Bearer ${secret}`;
  }

  /** `POST url` with `body` as JSON, sent with `headers`. */
  async post(props: {
    url: string;
    headers: Record<string, string>;
    body: object;
  }): Promise<BenchesResponse> {
    return this.answer(
      await this.app.inject({
        method: 'POST',
        url: props.url,
        headers: { ...props.headers, 'content-type': 'application/json' },
        payload: JSON.stringify(props.body),
      }),
    );
  }

  /** Posts `message` to `/api/benches/:benchId/:report` as the holder of `authorization`. */
  async report(props: {
    benchId: string;
    report: 'info' | 'metrics' | 'processes' | 'harnesses';
    authorization: string;
    message: object;
  }): Promise<BenchesResponse> {
    return this.post({
      url: `/api/benches/${props.benchId}/${props.report}`,
      headers: { authorization: props.authorization },
      body: props.message,
    });
  }

  /** `GET url` as the signed-in owner, or with `headers` when given. */
  async get(props: {
    url: string;
    headers?: Record<string, string>;
  }): Promise<BenchesResponse> {
    return this.answer(
      await this.app.inject({
        method: 'GET',
        url: props.url,
        headers: props.headers ?? { cookie: this.cookie },
      }),
    );
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  private async createAccount(props: {
    account: NewServiceAccount;
    cookie: string;
  }): Promise<{ id: string; workspaceId: string; secret: string }> {
    const created = await this.accounts.createAccount(props);
    const { id } = created.serviceAccount;
    const workspaceId = await this.workspaceOf(id);

    if (props.account.kind === 'bench') {
      this.records.addBench({
        principalId: id,
        workspaceId,
        benchId: props.account.benchId,
        name: props.account.name,
      });
    }
    return { id, workspaceId, secret: created.apiKey.secret };
  }

  /** The workspace that holds the service account `principalId`. */
  private async workspaceOf(principalId: string): Promise<string> {
    const principal = await this.accounts.repository.find({ id: principalId });
    if (principal === null) {
      throw new TypeError(`No service account ${principalId}`);
    }
    return principal.workspaceId;
  }

  private answer(response: LightMyRequestResponse): BenchesResponse {
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  static async start(): Promise<BenchesHarness> {
    const accounts = new ServiceAccountHarness();
    const records = new InMemoryBenchRecords();
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(harnessWebOrigin),
        accounts.auth,
        new BenchesModule({
          authentication: accounts.auth.agentAuthentication,
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          stateRepository: records,
          sampleRepository: records,
          rollupRepository: records,
          liveEvents,
          configRepository: new InMemoryBenchConfigs(),
          commandRepository: new InMemoryBenchCommands(),
          principals: accounts.repository,
          personalBenches: new InMemoryPersonalBenchRepository({
            principals: accounts.repository,
          }),
          sessionRepository: new InMemoryAgentRecords(),
        }),
      ],
    }).build();
    return new BenchesHarness({
      accounts,
      records,
      published,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
