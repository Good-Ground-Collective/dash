import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { expect, vi } from 'vitest';
import { z } from 'zod';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import {
  AgentSessionWatchdogWorkflows,
  agentSessionWatchdogScheduleName,
} from '#src/agents/services/agent-session-watchdog-workflows/agent-session-watchdog-workflows.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { RegistryDeviceAuthentication } from '#src/auth/exposures/device-authentication/device-authentication.ts';
import { InMemoryApnsRegistrations } from '#src/push/__tests__/support/in-memory-apns-registrations.ts';
import { FakeApnsSender } from '#src/push/__tests__/support/fake-apns-sender.ts';
import { FakePushSender } from '#src/push/__tests__/support/fake-push-sender.ts';
import { InMemoryPushSubscriptions } from '#src/push/__tests__/support/in-memory-push-subscriptions.ts';
import {
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { PushModule } from '#src/push/module.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const pushDeliveryFixturePropsSchema = z.object({
  webPush: z.boolean().default(true),
  apns: z.boolean().default(false),
});

export const settle = { timeout: 20_000, interval: 100 };

/** The push module on a DBOS runtime of its own, fed by the real Needs you triage over in-memory items and subscriptions, with a push service the test scripts. */
export class PushDeliveryFixture {
  readonly subscriptions = new InMemoryPushSubscriptions();
  readonly apnsRegistrations = new InMemoryApnsRegistrations();
  readonly sender = new FakePushSender();
  readonly apnsSender = new FakeApnsSender();
  readonly liveEvents = new InProcessLiveEvents();
  readonly items = new InMemoryNeedsYouItems();
  /** The person who owns the reporting service account the fixture's items come from. */
  readonly owner = reporterOwnerId;
  /** Who is in which workspace, which delivery checks. The owner starts in the founding one. */
  readonly workspaces = new InMemoryWorkspaces({
    members: [
      {
        workspaceId: foundingWorkspaceId,
        userId: reporterOwnerId,
        role: 'member',
        lastUsedAt: null,
        createdAt: new Date(),
      },
    ],
  });
  private readonly records = new InMemoryAgentRecords();
  private triage: RulesNeedsYouTriage | undefined;
  private publisher: ((event: LiveEvent) => Promise<void>) | undefined;
  private watchdogWorkflows: AgentSessionWatchdogWorkflows | undefined;
  private runtime: DbosWorkflowRuntime | undefined;
  private readonly configured: z.output<typeof pushDeliveryFixturePropsSchema>;

  /** Web Push is configured unless `webPush` is false. APNs is configured only when `apns` is true. */
  constructor(props: z.input<typeof pushDeliveryFixturePropsSchema> = {}) {
    this.configured = pushDeliveryFixturePropsSchema.parse(props);
  }

  /** `whileStarting` runs once DBOS has launched and the push queue does not exist yet. */
  async launch(props: {
    databaseUrl: string;
    database: string;
    whileStarting?: () => void;
  }) {
    const url = await this.emptyDatabase(props);

    const principals = await ReporterOwners.of([reporterId]);
    this.triage = new RulesNeedsYouTriage({
      repository: this.items,
      liveEvents: this.liveEvents,
      principals,
      questions: new RecordedSessionQuestions(),
    });
    this.registerWatchdog(principals);
    this.publisher = DBOS.registerWorkflow(
      async (event: LiveEvent) => {
        await DBOS.runStep(
          async () => {
            this.liveEvents.publish(event);
          },
          { name: 'publishNeedsYou' },
        );
      },
      { name: 'publishNeedsYouInStep' },
    );
    const module = new PushModule({
      subscriptions: this.subscriptions,
      apnsRegistrations: this.apnsRegistrations,
      liveEvents: this.liveEvents,
      webOrigin: 'https://dash.example.com',
      identity: { session: async () => null },
      devices: new RegistryDeviceAuthentication({
        registry: { verify: async () => null },
      }),
      workspaces: this.workspaces,
      webPush: this.configured.webPush
        ? { publicKey: 'B'.repeat(87), sender: this.sender }
        : null,
      apns: this.configured.apns ? { sender: this.apnsSender } : null,
    });
    module.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    props.whileStarting?.();
    await module.activate();
    await this.watchdogWorkflows?.activate();
    await DBOS.pauseSchedule(agentSessionWatchdogScheduleName);
  }

  begin(): void {
    this.subscriptions.rows.length = 0;
    this.subscriptions.listWithKind();
    this.apnsRegistrations.rows.length = 0;
    this.apnsSender.reset();
    this.items.items.length = 0;
    this.sender.reset();
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
  }

  async subscribe(props: { userId: string; endpoint: string }): Promise<void> {
    await this.subscriptions.save({
      userId: props.userId,
      endpoint: props.endpoint,
      p256dh: 'p256dh-key',
      auth: 'auth-secret',
    });
  }

  async registerApns(props: {
    userId: string;
    apnsToken: string;
  }): Promise<void> {
    await this.apnsRegistrations.save({
      deviceTokenId: crypto.randomUUID(),
      userId: props.userId,
      apnsToken: props.apnsToken,
      environment: 'sandbox',
    });
  }

  /** Opens a question for the owner, as the heartbeat triage does, and announces it. */
  async openQuestion(text: string): Promise<NeedsYouItem> {
    const item = await this.items.open({
      workspaceId: foundingWorkspaceId,
      reportedBy: reporterId,
      sessionId: 'session-1',
      agentId: 'code-reviewer',
      question: { text },
      kind: 'needs_input',
    });
    if (item === null) {
      throw new TypeError('The fixture could not open an item');
    }
    await this.triage?.announce({
      reportedBy: reporterId,
      opened: [item],
      resolved: [],
      cancelled: [],
    });
    return item;
  }

  /** Resolves the session's items, as an answering heartbeat does, and announces it. */
  async resolveQuestions(): Promise<void> {
    const resolved = await this.items.resolveSession({
      reportedBy: reporterId,
      sessionId: 'session-1',
      reason: 'answered',
    });
    await this.triage?.announce({
      reportedBy: reporterId,
      opened: [],
      resolved,
      cancelled: [],
    });
  }

  /** Publishes `event` from inside a DBOS step, as the watchdog and the objective sweeps publish theirs. */
  async publishInStep(event: LiveEvent): Promise<void> {
    if (this.publisher === undefined) {
      throw new TypeError('Launch the push fixture first');
    }
    await (await DBOS.startWorkflow(this.publisher)(event)).getResult();
  }

  /** Has a working session go quiet, then runs the real watchdog's tick at the first schedule minute 31 minutes after the heartbeat was received. */
  async loseSession(): Promise<void> {
    await this.records.record({
      reporterName: 'seth-laptop',
      benchId: 'studio-mac',
      reportedBy: reporterId,
      workspaceId: foundingWorkspaceId,
      hue: 'blue',
      message: AgentHeartbeatFixtures.message({
        seq: 1,
        sessionId: 'quiet-session',
      }),
    });
    const at = Math.ceil((Date.now() + 31 * 60_000) / 60_000) * 60_000;
    const handles = await DBOS.backfillSchedule(
      agentSessionWatchdogScheduleName,
      new Date(at - 1000),
      new Date(at + 1000),
    );
    await Promise.all(handles.map(async (handle) => handle.getResult()));
  }

  async untilPushed(count: number): Promise<void> {
    await vi.waitFor(() => {
      expect(this.sender.sent).toHaveLength(count);
    }, settle);
  }

  async untilApnsPushed(count: number): Promise<void> {
    await vi.waitFor(() => {
      expect(this.apnsSender.sent).toHaveLength(count);
    }, settle);
  }

  async untilApnsCleared(count: number): Promise<void> {
    await vi.waitFor(() => {
      expect(this.apnsSender.cleared).toHaveLength(count);
    }, settle);
  }

  /** Publishes the `question.closed` event for a question answered in Dash. */
  closeQuestion(questionId: string): void {
    this.liveEvents.publish(
      NeedsYouEvents.questionClosed({ userId: this.owner, questionId }),
    );
  }

  async untilSettled(): Promise<void> {
    await vi.waitFor(async () => {
      expect(await this.unfinished()).toHaveLength(0);
    }, settle);
  }

  /** Waits until the delivery queued for the item has run to its end, whether or not it pushed anything, and nothing else is queued. */
  async untilDeliveryRan(itemId: string): Promise<void> {
    await vi.waitFor(async () => {
      const [delivery] = await DBOS.listWorkflows({
        workflowIDs: [`push:${itemId}`],
      });
      expect(delivery?.status).toBe('SUCCESS');
    }, settle);
    await this.untilSettled();
  }

  async started() {
    return DBOS.listWorkflows({ workflowName: 'pushDeliver' });
  }

  async startedClears() {
    return DBOS.listWorkflows({ workflowName: 'pushClear' });
  }

  private async unfinished() {
    const status: ('ENQUEUED' | 'PENDING')[] = ['ENQUEUED', 'PENDING'];
    return [
      ...(await DBOS.listWorkflows({ workflowName: 'pushDeliver', status })),
      ...(await DBOS.listWorkflows({ workflowName: 'pushClear', status })),
    ];
  }

  /** Drops `database` from the server at `databaseUrl`, for DBOS to create again, and answers its URL. */
  private async emptyDatabase(props: {
    databaseUrl: string;
    database: string;
  }): Promise<URL> {
    const url = new URL(props.databaseUrl);
    const server = new pg.Client({ connectionString: url.toString() });
    await server.connect();
    try {
      await server.query(
        `drop database if exists ${props.database} with (force)`,
      );
    } finally {
      await server.end();
    }
    url.pathname = `/${props.database}`;
    return url;
  }

  private registerWatchdog(
    principals: ConstructorParameters<
      typeof RulesNeedsYouTriage
    >[0]['principals'],
  ): void {
    const workflows = new AgentSessionWatchdogWorkflows({
      watchdog: new PublishingAgentSessionWatchdog({
        repository: this.records,
        liveEvents: this.liveEvents,
        triage: new RulesNeedsYouTriage({
          repository: this.items,
          liveEvents: this.liveEvents,
          principals,
          questions: new RecordedSessionQuestions(),
        }),
      }),
    });
    workflows.registerWorkflows();
    this.watchdogWorkflows = workflows;
  }
}
