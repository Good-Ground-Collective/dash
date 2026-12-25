import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { z } from 'zod';

import {
  AgentHeartbeatFixtures,
  everyFoundingSessionFilter,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ClaudeCodeMetricsFixtures } from '#src/agents/__tests__/support/claude-code-metrics-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryAgentSessionUsage } from '#src/agents/__tests__/support/in-memory-agent-session-usage.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import {
  agentSessionsSchema,
  type AgentSession,
} from '#src/agents/contracts/agent-session.ts';
import { needsYouItemsSchema } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { AgentsModule } from '#src/agents/module.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { ArtifactMailboxWorld } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-world.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';

const responseBodySchema = z.record(z.string(), z.json());

const agentsHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  records: z.instanceof(InMemoryAgentRecords),
  needsYouItems: z.instanceof(InMemoryNeedsYouItems),
  questions: z.instanceof(InMemoryAgentQuestions),
  usage: z.instanceof(InMemoryAgentSessionUsage),
  published: z
    .custom<LiveEvent[]>((value) => Array.isArray(value))
    .describe('The array live events are pushed into, kept by reference.'),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** A JSON answer from Mission Control. */
export interface AgentsResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with auth and agents over in-memory records, a signed-in owner, and the live events it published. */
export class AgentsHarness {
  readonly accounts: ServiceAccountHarness;
  readonly records: InMemoryAgentRecords;
  readonly needsYouItems: InMemoryNeedsYouItems;
  readonly questions: InMemoryAgentQuestions;
  readonly usage: InMemoryAgentSessionUsage;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  private nextSeq = 0;
  private benchAuthorization = '';

  private constructor(props: z.input<typeof agentsHarnessPropsSchema>) {
    const parsed = agentsHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.records = parsed.records;
    this.needsYouItems = parsed.needsYouItems;
    this.questions = parsed.questions;
    this.usage = parsed.usage;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Signs in someone who works only in a workspace of their own, and answers their cookie. */
  async memberOfAnotherWorkspace(): Promise<string> {
    const email = 'grace@example.com';
    const cookie = await this.accounts.signIn({ email, inNoWorkspace: true });
    const workspace = await this.accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: this.accounts.personIdOf({ email }),
    });
    await this.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
    return cookie;
  }

  /** Creates a service account and answers its key's secret and ids. */
  async keyFor(account: NewServiceAccount): Promise<{
    secret: string;
    keyId: string;
    serviceAccountId: string;
  }> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account,
    });
    return {
      secret: created.apiKey.secret,
      keyId: created.apiKey.key.id,
      serviceAccountId: created.serviceAccount.id,
    };
  }

  /** Creates a bench key that `send` and `sendBatch` report with. */
  async useBenchKey(account: NewServiceAccount): Promise<void> {
    const { secret } = await this.keyFor(account);
    this.benchAuthorization = `Bearer ${secret}`;
  }

  /** Posts `json` to `seth-laptop/heartbeats` with the bench key. */
  async send(json: string): Promise<AgentsResponse> {
    return this.post({
      path: 'seth-laptop/heartbeats',
      headers: { authorization: this.benchAuthorization },
      json,
    });
  }

  /** Posts `json` to `seth-laptop/heartbeats/batch` with the bench key. */
  async sendBatch(json: string): Promise<AgentsResponse> {
    return this.post({
      path: 'seth-laptop/heartbeats/batch',
      headers: { authorization: this.benchAuthorization },
      json,
    });
  }

  /** Posts OTLP metrics to `otlp/v1/metrics` as the bench key, or with `headers` when given. */
  async sendMetrics(props: {
    payload: string | Buffer;
    headers?: Record<string, string>;
    contentType?: string;
  }): Promise<AgentsResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: '/api/agents/otlp/v1/metrics',
      headers: {
        authorization: this.benchAuthorization,
        ...props.headers,
        'content-type': props.contentType ?? 'application/json',
      },
      payload: props.payload,
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Posts `json` to `/api/agents/:path`, such as `seth-laptop/heartbeats`. */
  async post(props: {
    path: string;
    headers: Record<string, string>;
    json: string;
  }): Promise<AgentsResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/agents/${props.path}`,
      headers: { ...props.headers, 'content-type': 'application/json' },
      payload: props.json,
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Reports a new heartbeat as `reporterName`, each with the next `seq`. */
  async report(props: {
    reporterName: string;
    headers: Record<string, string>;
  }): Promise<{
    statusCode: number;
    code: AgentsResponse['body'][string] | undefined;
  }> {
    const response = await this.post({
      path: `${props.reporterName}/heartbeats`,
      headers: props.headers,
      json: JSON.stringify(
        AgentHeartbeatFixtures.message({ seq: this.nextSeq++ }),
      ),
    });
    return { statusCode: response.statusCode, code: response.body['code'] };
  }

  async sessions(props: {
    headers: Record<string, string>;
  }): Promise<AgentsResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: '/api/agents/sessions',
      headers: props.headers,
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Posts one export of Claude Code metrics as the bench key. */
  async sendUsage(
    options: Parameters<typeof ClaudeCodeMetricsFixtures.json>[0],
  ): Promise<AgentsResponse> {
    return this.sendMetrics({
      payload: ClaudeCodeMetricsFixtures.json(options),
    });
  }

  /** The sessions `GET /api/agents/sessions` answers to the signed-in owner. */
  async agentSessions(): Promise<AgentSession[]> {
    const response = await this.sessions({ headers: { cookie: this.cookie } });
    return agentSessionsSchema.parse(response.body).sessions;
  }

  async needsYou(props: {
    headers: Record<string, string>;
  }): Promise<AgentsResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: '/api/needs-you',
      headers: props.headers,
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Sends a heartbeat from the bench as `seth-laptop`, with `payload` laid over the fixture's. */
  async heartbeat(
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
  ): Promise<void> {
    await this.send(JSON.stringify(AgentHeartbeatFixtures.message(payload)));
  }

  /** Posts the dismissal of item `id`, as the signed-in owner or with `headers` when given. */
  async dismissNeedsYou(props: {
    id: string;
    headers?: Record<string, string>;
  }): Promise<AgentsResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/needs-you/${props.id}/dismiss`,
      headers: props.headers ?? { cookie: this.cookie },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Opens a `stopped_responding` item for the bench's session, as the watchdog does when it marks the session lost, and answers its id. */
  async loseSession(props: { sessionId: string }): Promise<string> {
    const [state] = await this.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    const item = await this.needsYouItems.open({
      reportedBy: state?.reportedBy ?? '',
      sessionId: props.sessionId,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (item === null) throw new Error('The session already has an open item');
    return item.id;
  }

  /** The open items `GET /api/needs-you` answers to the signed-in owner, or to the person holding `cookie`. */
  async openNeedsYou(props: { cookie?: string } = {}): Promise<NeedsYouItem[]> {
    const response = await this.needsYou({
      headers: { cookie: props.cookie ?? this.cookie },
    });
    return needsYouItemsSchema.parse(response.body).items;
  }

  /** The `needs-you.*` events published so far, by type. */
  publishedNeedsYouTypes(): string[] {
    return this.published
      .map((event) => event.type)
      .filter((type) => type.startsWith('needs-you.'));
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<AgentsHarness> {
    const accounts = new ServiceAccountHarness();
    const records = new InMemoryAgentRecords();
    const questions = new InMemoryAgentQuestions();
    const needsYouItems = new InMemoryNeedsYouItems({
      records,
      asks: { questions, ...new ArtifactMailboxWorld().lookup },
    });
    const usage = new InMemoryAgentSessionUsage();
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
        new AgentsModule({
          authentication: accounts.auth.agentAuthentication,
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          heartbeatRepository: records,
          sessionRepository: records,
          usageRepository: usage,
          needsYouRepository: needsYouItems,
          liveEvents,
          principals: accounts.repository,
          summaries: new RecordedSessionSummaryRequests(),
          sessionQuestions: new RecordedSessionQuestions(),
        }),
      ],
    }).build();
    return new AgentsHarness({
      accounts,
      records,
      needsYouItems,
      questions,
      usage,
      published,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
