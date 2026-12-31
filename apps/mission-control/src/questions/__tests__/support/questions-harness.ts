import { z } from 'zod';

import type { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import type { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  type AgentNeedsYouItem,
  needsYouItemsSchema,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { InMemoryAgentReports } from '#src/agent-reports/__tests__/support/in-memory-agent-reports.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ArtifactMailboxWorld } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-world.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';
import { QuestionsHttpApp } from '#src/questions/__tests__/support/modules/questions-http-app.ts';
import { InMemoryQuestionsModule } from '#src/questions/__tests__/support/modules/in-memory-questions-module.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';

const responseBodySchema = z.record(z.string(), z.json());

const questionsHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  needsYouItems: z.instanceof(InMemoryNeedsYouItems),
  questions: z.instanceof(InMemoryAgentQuestions),
  missionNotes: z.instanceof(InMemoryMissionNotes),
  agentReports: z.instanceof(InMemoryAgentReports),
  artifactMailbox: z.instanceof(ArtifactMailboxWorld),
  renderer: z.instanceof(FakeRenderer),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** A JSON answer from Mission Control. */
export interface MailboxResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with auth, agents and questions over in-memory records, a signed-in owner, and the live events it published. */
export class QuestionsHarness {
  readonly accounts: ServiceAccountHarness;
  readonly needsYouItems: InMemoryNeedsYouItems;
  readonly questions: InMemoryAgentQuestions;
  readonly missionNotes: InMemoryMissionNotes;
  readonly agentReports: InMemoryAgentReports;
  readonly artifactWorld: InMemoryArtifactWorld;
  readonly store: InMemoryObjectStore;
  readonly renderer: FakeRenderer;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  private nextSeq = 0;
  private benchAuthorization = '';
  private benchPrincipalId = '';

  private constructor(props: z.input<typeof questionsHarnessPropsSchema>) {
    const parsed = questionsHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.needsYouItems = parsed.needsYouItems;
    this.questions = parsed.questions;
    this.missionNotes = parsed.missionNotes;
    this.agentReports = parsed.agentReports;
    this.artifactWorld = parsed.artifactMailbox.world;
    this.store = parsed.artifactMailbox.store;
    this.renderer = parsed.renderer;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Creates a service account and answers the `authorization` header of its key. */
  async authorizationFor(account: NewServiceAccount): Promise<string> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account,
    });
    return `Bearer ${created.apiKey.secret}`;
  }

  /** Creates a bench key that `deliverAsBench` and `heartbeatAsBench` use. */
  async useBenchKey(account: NewServiceAccount): Promise<void> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account,
    });
    this.benchAuthorization = `Bearer ${created.apiKey.secret}`;
    this.benchPrincipalId = created.serviceAccount.id;
  }

  /** The id of the service account `useBenchKey` created, which reports as `reportedBy`. */
  benchPrincipal(): string {
    return this.benchPrincipalId;
  }

  /** The `authorization` header of the bench key `useBenchKey` created. */
  benchKey(): string {
    return this.benchAuthorization;
  }

  /** Delivers `messages` with the bench key, as `seth-laptop` unless `reporterName` says otherwise. */
  async deliverAsBench(
    messages: unknown[],
    reporterName = 'seth-laptop',
  ): Promise<MailboxResponse> {
    return this.deliver({
      reporterName,
      authorization: this.benchAuthorization,
      messages,
    });
  }

  /** Reports a heartbeat as `seth-laptop` with the bench key. */
  async heartbeatAsBench(
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
  ): Promise<void> {
    await this.heartbeat({
      reporterName: 'seth-laptop',
      authorization: this.benchAuthorization,
      payload,
    });
  }

  /** Posts `body` to `/api/agents/:reporterName/mailbox` with `authorization`, or without a key when it is omitted. */
  async mailbox(props: {
    reporterName: string;
    authorization?: string;
    body: unknown;
  }): Promise<MailboxResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/agents/${props.reporterName}/mailbox`,
      headers: {
        'content-type': 'application/json',
        authorization: props.authorization ?? '',
      },
      payload: JSON.stringify(props.body),
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Posts `messages` as `reporterName`. */
  async deliver(props: {
    reporterName: string;
    authorization: string;
    messages: unknown[];
  }): Promise<MailboxResponse> {
    return this.mailbox({
      reporterName: props.reporterName,
      authorization: props.authorization,
      body: { messages: props.messages },
    });
  }

  /** Reports a heartbeat as `reporterName` with the next `seq`, with `payload` laid over the fixture's. */
  async heartbeat(props: {
    reporterName: string;
    authorization: string;
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0];
  }): Promise<void> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/agents/${props.reporterName}/heartbeats`,
      headers: {
        authorization: props.authorization,
        'content-type': 'application/json',
      },
      payload: JSON.stringify(
        AgentHeartbeatFixtures.message({
          seq: this.nextSeq++,
          ...props.payload,
        }),
      ),
    });
    if (response.statusCode >= 300) {
      throw new Error(`The heartbeat was refused: ${response.body}`);
    }
  }

  /** The open items `GET /api/needs-you` answers to the signed-in owner. */
  async openNeedsYou(): Promise<AgentNeedsYouItem[]> {
    const response = await this.app.inject({
      method: 'GET',
      url: '/api/needs-you',
      headers: { cookie: this.cookie },
    });
    return needsYouItemsSchema
      .parse(response.json())
      .items.filter(
        (item): item is AgentNeedsYouItem => item.kind === 'needs_input',
      );
  }

  /** Posts the dismissal of item `id` as the signed-in owner. */
  async dismissNeedsYou(props: { id: string }): Promise<MailboxResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/needs-you/${props.id}/dismiss`,
      headers: { origin: harnessWebOrigin, cookie: this.cookie },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Asks a question through the mailbox with the bench key, and answers its id and the id of the item that asks it. */
  async ask(): Promise<{ id: string; itemId: string }> {
    const message = AgentQuestionFixtures.message();
    await this.deliverAsBench([message]);
    const [item] = await this.openNeedsYou();
    if (item === undefined) throw new Error('The question opens an item');
    return { id: message.id, itemId: item.id };
  }

  /** The signed-in person who owns the bench. */
  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** The events of `type` published so far. */
  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  /** Posts `payload` to `/api/needs-you/:itemId/answer` with `headers` laid over a JSON content type, the web origin and the signed-in owner's cookie. */
  async answer(props: {
    itemId: string;
    payload: string;
    headers?: Record<string, string | undefined>;
  }): Promise<MailboxResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/needs-you/${props.itemId}/answer`,
      headers: Object.fromEntries(
        Object.entries({
          'content-type': 'application/json',
          origin: harnessWebOrigin,
          cookie: this.cookie,
          ...props.headers,
        }).filter(([, value]) => value !== undefined),
      ),
      payload: props.payload,
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** The id of the open item the question asked, which an answer goes to. */
  async itemOf(questionId: string): Promise<string> {
    const [item] = (await this.openNeedsYou()).filter((candidate) =>
      candidate.asks?.some((ask) => ask.questionId === questionId),
    );
    if (item === undefined) {
      throw new Error(`No open item asks question ${questionId}`);
    }
    return item.id;
  }

  /** The `needs-you.opened` events published so far. */
  openedEvents(): LiveEvent[] {
    return this.published.filter((event) => event.type === 'needs-you.opened');
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<QuestionsHarness> {
    const accounts = new ServiceAccountHarness();
    const records = new InMemoryAgentRecords();
    const questions = new InMemoryAgentQuestions({
      principals: accounts.repository,
    });
    const missionNotes = new InMemoryMissionNotes();
    const agentReports = new InMemoryAgentReports();
    const artifactMailbox = new ArtifactMailboxWorld();
    const needsYouItems = new InMemoryNeedsYouItems({
      records,
      asks: { questions, ...artifactMailbox.lookup },
      artifacts: artifactMailbox.world.artifacts,
    });
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));

    const artifactsModule = artifactMailbox.module({
      auth: accounts.auth,
      liveEvents,
      workspaces: accounts.workspaces,
    });
    const questionsModule = InMemoryQuestionsModule.of({
      accounts,
      questions,
      needsYouItems,
      liveEvents,
      artifactMailbox,
      missionNotes,
      agentReports,
    });
    const app = await QuestionsHttpApp.build({
      accounts,
      records,
      questions,
      needsYouItems,
      liveEvents,
      artifactsModule,
      questionsModule,
    });
    const cookie = await accounts.signIn();
    return new QuestionsHarness({
      accounts,
      needsYouItems,
      questions,
      missionNotes,
      agentReports,
      artifactMailbox,
      renderer: await FakeRenderer.registered({ accounts, cookie, app }),
      published,
      app,
      cookie,
    });
  }
}
