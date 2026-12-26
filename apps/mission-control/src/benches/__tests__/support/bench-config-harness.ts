import type { LightMyRequestResponse } from 'fastify';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { InMemoryBenchCommands } from '#src/benches/__tests__/support/in-memory-bench-commands.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { InMemoryPersonalBenchRepository } from '#src/benches/__tests__/support/in-memory-personal-benches.ts';
import { BenchesModule } from '#src/benches/module.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

const responseBodySchema = z.record(z.string(), z.json());
const etagHeaderSchema = z.object({ etag: z.string().optional() });

const benchesHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  configs: z.instanceof(InMemoryBenchConfigs),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

export const studioMac: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['heartbeat:write'],
};

export const otherMac: NewServiceAccount = {
  kind: 'bench',
  name: 'Other Mac',
  benchId: 'other-mac',
  description: 'Another desk',
  scopes: ['heartbeat:write'],
};

export const ciReviewer: NewServiceAccount = {
  kind: 'agent',
  name: 'CI reviewer',
  agentName: 'ci-reviewer',
  description: 'Runs in GitHub Actions',
  scopes: ['heartbeat:write'],
};

/** A JSON answer from Mission Control, with the headers a poller reads. */
export interface BenchConfigResponse {
  statusCode: number;
  etag: string | undefined;
  body: z.infer<typeof responseBodySchema> | null;
}

/** Mission Control with auth and benches over in-memory configs, and a signed-in owner of every account the harness creates. */
export class BenchConfigHarness {
  readonly accounts: ServiceAccountHarness;
  readonly configs: InMemoryBenchConfigs;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof benchesHarnessPropsSchema>) {
    const parsed = benchesHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.configs = parsed.configs;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Creates a service account and answers its key's secret and id. */
  async keyFor(
    account: NewServiceAccount,
  ): Promise<{ secret: string; serviceAccountId: string }> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account,
    });
    return {
      secret: created.apiKey.secret,
      serviceAccountId: created.serviceAccount.id,
    };
  }

  /** What a bench's daemon sends: a `GET` of `/api/benches/:benchId/config`, with the key as a bearer token and `query` as given. */
  async pull(props: {
    benchId: string;
    query?: string;
    secret?: string;
    headers?: Record<string, string>;
  }): Promise<BenchConfigResponse> {
    const authorization =
      props.secret === undefined
        ? {}
        : { authorization: `Bearer ${props.secret}` };
    return this.get({
      url: `/api/benches/${props.benchId}/config${props.query ?? '?os=darwin'}`,
      headers: { ...authorization, ...props.headers },
    });
  }

  async get(props: {
    url: string;
    headers: Record<string, string>;
  }): Promise<BenchConfigResponse> {
    return this.answer(
      await this.app.inject({
        method: 'GET',
        url: props.url,
        headers: props.headers,
      }),
    );
  }

  async put(props: {
    url: string;
    headers: Record<string, string>;
    body: unknown;
  }): Promise<BenchConfigResponse> {
    return this.answer(
      await this.app.inject({
        method: 'PUT',
        url: props.url,
        headers: { ...props.headers, 'content-type': 'application/json' },
        payload: JSON.stringify(props.body),
      }),
    );
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  private answer(
    response: Pick<LightMyRequestResponse, 'statusCode' | 'headers' | 'body'>,
  ): BenchConfigResponse {
    return {
      statusCode: response.statusCode,
      etag: etagHeaderSchema.parse(response.headers).etag,
      body:
        response.body === ''
          ? null
          : responseBodySchema.parse(JSON.parse(response.body)),
    };
  }

  static async start(): Promise<BenchConfigHarness> {
    const accounts = new ServiceAccountHarness();
    const configs = new InMemoryBenchConfigs();
    const records = new InMemoryBenchRecords();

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
          liveEvents: new InProcessLiveEvents(),
          configRepository: configs,
          commandRepository: new InMemoryBenchCommands(),
          principals: accounts.repository,
          personalBenches: new InMemoryPersonalBenchRepository({
            principals: accounts.repository,
          }),
          sessionRepository: new InMemoryAgentRecords(),
        }),
      ],
    }).build();
    return new BenchConfigHarness({
      accounts,
      configs,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
