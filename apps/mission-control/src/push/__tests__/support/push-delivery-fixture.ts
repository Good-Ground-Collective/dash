import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { expect, vi } from 'vitest';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { FakePushSender } from '#src/push/__tests__/support/fake-push-sender.ts';
import { InMemoryPushSubscriptions } from '#src/push/__tests__/support/in-memory-push-subscriptions.ts';
import { reporterId } from '#src/push/__tests__/support/needs-you-events.ts';
import { PushModule } from '#src/push/module.ts';

export const settle = { timeout: 20_000, interval: 100 };

/** The push module on a DBOS runtime of its own, fed by the real Needs you triage over in-memory items and subscriptions, with a push service the test scripts. */
export class PushDeliveryFixture {
  readonly subscriptions = new InMemoryPushSubscriptions();
  readonly sender = new FakePushSender();
  readonly liveEvents = new InProcessLiveEvents();
  readonly items = new InMemoryNeedsYouItems();
  /** The person who owns the reporting service account the fixture's items come from. */
  readonly owner = reporterOwnerId;
  private triage: RulesNeedsYouTriage | undefined;
  private runtime: DbosWorkflowRuntime | undefined;

  async launch(props: { databaseUrl: string; database: string }) {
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

    this.triage = new RulesNeedsYouTriage({
      repository: this.items,
      liveEvents: this.liveEvents,
      principals: await ReporterOwners.of([reporterId]),
    });
    const module = new PushModule({
      subscriptions: this.subscriptions,
      liveEvents: this.liveEvents,
      webOrigin: 'https://dash.example.com',
      identity: { session: async () => null },
      webPush: { publicKey: 'B'.repeat(87), sender: this.sender },
    });
    module.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await module.activate();
  }

  begin(): void {
    this.subscriptions.rows.length = 0;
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

  /** Opens a question for the owner, as the heartbeat triage does, and announces it. */
  async openQuestion(text: string): Promise<NeedsYouItem> {
    const item = await this.items.open({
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
    });
    return item;
  }

  /** Resolves the session's items, as an answering heartbeat does, and announces it. */
  async resolveQuestions(): Promise<void> {
    const resolved = await this.items.resolveSession({
      reportedBy: reporterId,
      sessionId: 'session-1',
    });
    await this.triage?.announce({
      reportedBy: reporterId,
      opened: [],
      resolved,
    });
  }

  async untilPushed(count: number): Promise<void> {
    await vi.waitFor(() => {
      expect(this.sender.sent).toHaveLength(count);
    }, settle);
  }

  async untilSettled(): Promise<void> {
    await vi.waitFor(async () => {
      expect(await this.unfinished()).toHaveLength(0);
    }, settle);
  }

  async started() {
    return DBOS.listWorkflows({ workflowName: 'pushDeliver' });
  }

  private async unfinished() {
    return DBOS.listWorkflows({
      workflowName: 'pushDeliver',
      status: ['ENQUEUED', 'PENDING'],
    });
  }
}
