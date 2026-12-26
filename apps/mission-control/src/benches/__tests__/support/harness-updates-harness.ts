import type { InjectOptions } from 'fastify';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import {
  BenchFixtures,
  studioMac,
} from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchCommands } from '#src/benches/__tests__/support/in-memory-bench-commands.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { BenchCommandResultMessage } from '#src/benches/contracts/bench-command.ts';
import type { BenchInfoPayload } from '#src/benches/contracts/bench-state.ts';
import { InMemoryPersonalBenchRepository } from '#src/benches/__tests__/support/in-memory-personal-benches.ts';
import { BenchesModule } from '#src/benches/module.ts';
import type { HarnessLatestVersions as LatestReleaseVersions } from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const responseBodySchema = z.record(z.string(), z.json());

const harnessUpdatesHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  records: z.instanceof(InMemoryBenchRecords),
  commands: z.instanceof(InMemoryBenchCommands),
  latest: z
    .custom<Record<string, string>>()
    .describe(
      'The latest releases, kept by reference so tests can change them.',
    ),
  toolingLatest: z
    .custom<Record<string, string>>()
    .describe(
      'The latest daemon and plugin versions, kept by reference so tests can change them.',
    ),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

export interface HarnessUpdatesResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Latest releases that tests set, in place of asking npm and GitHub. */
class FixedLatestReleaseVersions implements LatestReleaseVersions {
  private readonly versions: Record<string, string>;

  constructor(versions: Record<string, string>) {
    this.versions = versions;
  }

  async latest(): Promise<Record<string, string>> {
    return { ...this.versions };
  }
}

/** Mission Control with auth and benches over in-memory records, a signed-in owner, and latest releases the test controls. */
export class HarnessUpdatesHarness {
  readonly accounts: ServiceAccountHarness;
  readonly records: InMemoryBenchRecords;
  readonly commands: InMemoryBenchCommands;
  readonly latest: Record<string, string>;
  readonly toolingLatest: Record<string, string>;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof harnessUpdatesHarnessPropsSchema>) {
    const parsed = harnessUpdatesHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.records = parsed.records;
    this.commands = parsed.commands;
    this.latest = parsed.latest;
    this.toolingLatest = parsed.toolingLatest;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Pairs the bench `studio-mac` as the owner, with the harness update permission when `harnessUpdate` is set, reports `harnesses` for it, and answers the `Authorization` header its key sends. */
  async pairStudioMac(props: {
    harnessUpdate: boolean;
    harnesses: { id: string; version: string }[];
  }): Promise<string> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account: studioMac,
    });
    this.records.addBench({
      principalId: created.serviceAccount.id,
      workspaceId: foundingWorkspaceId,
      benchId: 'studio-mac',
      name: studioMac.name,
    });

    let secret = created.apiKey.secret;
    if (props.harnessUpdate) {
      await this.accounts.repository.updateScopes({
        id: created.serviceAccount.id,
        scopes: apiKeyScopes.forPairedBench({
          harnessUpdate: true,
          tasks: false,
        }),
      });
      const reissued = await this.accounts.auth.serviceAccounts.issueKey({
        context: await this.accounts.auth.identity.auth.$context,
        workspaceId: foundingWorkspaceId,
        input: { serviceAccountId: created.serviceAccount.id },
      });
      secret = reissued.secret;
    }

    const authorization = `Bearer ${secret}`;
    await this.reportHarnesses({ authorization, harnesses: props.harnesses });
    return authorization;
  }

  /** Pairs `studio-mac` with the harness update permission, reporting Claude Code 2.1.0 and Codex 0.40.0. */
  async pairForUpdates(): Promise<string> {
    return this.pairStudioMac({
      harnessUpdate: true,
      harnesses: [
        { id: 'claude-code', version: '2.1.0' },
        { id: 'codex', version: '0.40.0' },
      ],
    });
  }

  /** Asks for an update of `harnessId` on `studio-mac` as its owner, and answers the new command's id. */
  async requestUpdate(harnessId: string): Promise<string> {
    const requested = await this.send({
      method: 'POST',
      url: '/api/benches/studio-mac/harness-updates',
      body: { harnessId },
    });
    return String(requested.body['commandId']);
  }

  /** What a daemon fetches with the key behind `authorization`, for `studio-mac` unless `benchId` says otherwise. */
  async fetchCommands(props: {
    authorization: string;
    benchId?: string;
  }): Promise<HarnessUpdatesResponse> {
    return this.send({
      method: 'GET',
      url: `/api/benches/${props.benchId ?? 'studio-mac'}/commands`,
      headers: { authorization: props.authorization },
    });
  }

  /** What `studio-mac`'s daemon posts when an update ends. */
  async postResult(props: {
    authorization: string;
    message: BenchCommandResultMessage;
  }): Promise<HarnessUpdatesResponse> {
    return this.send({
      method: 'POST',
      url: '/api/benches/studio-mac/commands/results',
      headers: { authorization: props.authorization },
      body: props.message,
    });
  }

  /** The owner's view of `studio-mac`'s harnesses. */
  async harnessMatrix(): Promise<HarnessUpdatesResponse> {
    return this.send({
      method: 'GET',
      url: '/api/benches/studio-mac/harness-updates',
    });
  }

  /** The owner's view of `studio-mac`'s daemon and plugin versions. */
  async tooling(): Promise<HarnessUpdatesResponse> {
    return this.send({ method: 'GET', url: '/api/benches/studio-mac/tooling' });
  }

  /** What `studio-mac`'s daemon posts to describe itself, with `payload` laid over the usual description. */
  async reportInfo(props: {
    authorization: string;
    payload: Partial<BenchInfoPayload>;
  }): Promise<HarnessUpdatesResponse> {
    const info = BenchFixtures.info();
    return this.send({
      method: 'POST',
      url: '/api/benches/studio-mac/info',
      headers: { authorization: props.authorization },
      body: {
        ...info,
        schemaVersion: '1.1',
        payload: { ...info.payload, ...props.payload },
      },
    });
  }

  async reportHarnesses(props: {
    authorization: string;
    harnesses: { id: string; version: string }[];
  }): Promise<HarnessUpdatesResponse> {
    return this.send({
      method: 'POST',
      url: '/api/benches/studio-mac/harnesses',
      headers: { authorization: props.authorization },
      body: {
        ...BenchFixtures.harnesses(),
        payload: { harnesses: props.harnesses },
      },
    });
  }

  /** A request as the signed-in owner, unless `headers` say otherwise. */
  async send(props: {
    method: 'GET' | 'POST';
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }): Promise<HarnessUpdatesResponse> {
    const headers = { ...(props.headers ?? { cookie: this.cookie }) };
    const options: InjectOptions = {
      method: props.method,
      url: props.url,
      headers,
    };
    if (props.body !== undefined) {
      headers['content-type'] = 'application/json';
      options.payload = JSON.stringify(props.body);
    }

    const response = await this.app.inject(options);
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** The `bench.command-result` a daemon sends for update `commandId`, with `payload` laid over a clean `updated` outcome. */
  static result(props: {
    commandId: string;
    harnessId?: string;
    payload?: Partial<BenchCommandResultMessage['payload']>;
  }): BenchCommandResultMessage {
    return {
      schemaVersion: '2.0',
      kind: 'bench.command-result',
      id: crypto.randomUUID(),
      emittedAt: '2026-11-30T12:00:00.000Z',
      payload: {
        commandId: props.commandId,
        harnessId: props.harnessId ?? 'claude-code',
        outcome: 'updated',
        exitStatus: 0,
        outputTail: 'Updated',
        ...props.payload,
      },
    };
  }

  static async start(): Promise<HarnessUpdatesHarness> {
    const accounts = new ServiceAccountHarness();
    const records = new InMemoryBenchRecords();
    const commands = new InMemoryBenchCommands();
    const latest: Record<string, string> = {};
    const toolingLatest: Record<string, string> = {};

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
          configRepository: new InMemoryBenchConfigs(),
          commandRepository: commands,
          latestVersions: new FixedLatestReleaseVersions(latest),
          toolingVersions: new FixedLatestReleaseVersions(toolingLatest),
          principals: accounts.repository,
          personalBenches: new InMemoryPersonalBenchRepository({
            principals: accounts.repository,
          }),
          sessionRepository: new InMemoryAgentRecords(),
        }),
      ],
    }).build();
    return new HarnessUpdatesHarness({
      accounts,
      records,
      commands,
      latest,
      toolingLatest,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
