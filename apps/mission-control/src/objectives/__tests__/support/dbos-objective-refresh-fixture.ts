import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';

import {
  adaId,
  ConnectionsHarness,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  objectivesSyncedEventSchema,
  objectivesSyncedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import { objectiveWebhookEvents } from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import type {
  ObjectiveReconcile,
  ObjectiveSyncOutcome,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { ObjectiveRefreshHandler } from '#src/objectives/services/objective-refresh-handler/objective-refresh-handler.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Reads nothing; it records each connection it was asked to read, and knows which connections feed objectives. */
class RecordingObjectiveReconcile implements ObjectiveReconcile {
  readonly synced: string[] = [];
  readonly feeding = new Set<string>();
  readonly attempted = new Map<string, Date>();
  maxConcurrent = 0;

  private running = 0;
  private gate: Promise<void> | null = null;
  private openGate: (() => void) | null = null;

  private readonly harness: ConnectionsHarness;

  constructor(props: { harness: ConnectionsHarness }) {
    this.harness = props.harness;
  }

  async dueConnectionIds(): Promise<string[]> {
    return [];
  }

  async connectionIdsOf(): Promise<string[]> {
    return [];
  }

  async connectionIdsOfJiraSite(): Promise<string[]> {
    return [];
  }

  async lastAttemptedAt(props: { connectionId: string }): Promise<Date | null> {
    return this.attempted.get(props.connectionId) ?? null;
  }

  async connectionIdOf(props: {
    provider: string;
    installationId: string;
  }): Promise<string | null> {
    const connections =
      await this.harness.connections.connectionsForInstallations({
        provider: props.provider,
        installationIds: [props.installationId],
      });
    const connectionId =
      connections.get(props.installationId)?.connectionId ?? null;
    return connectionId !== null && this.feeding.has(connectionId)
      ? connectionId
      : null;
  }

  /** Makes every read that starts from now on wait until `release`. */
  hold(): void {
    this.gate = new Promise((resolve) => {
      this.openGate = resolve;
    });
  }

  release(): void {
    this.openGate?.();
    this.gate = null;
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<ObjectiveSyncOutcome> {
    this.synced.push(props.connectionId);
    this.running += 1;
    this.maxConcurrent = Math.max(this.maxConcurrent, this.running);
    try {
      await this.gate;
    } finally {
      this.running -= 1;
    }
    return { status: 'synced', workspaceId: foundingWorkspaceId };
  }
}

/**
 * The connections module delivering GitHub webhooks to the objectives' refresh handlers on
 * DBOS over a disposable database. Reads only record the connection they were asked for, a
 * requested refresh waits one second instead of ten, and the window between reads is four
 * seconds instead of five minutes, measured from the time a test records in `reconcile.attempted`.
 */
export class DbosObjectiveRefreshFixture {
  readonly harness = new ConnectionsHarness();
  readonly reconcile = new RecordingObjectiveReconcile({
    harness: this.harness,
  });
  readonly liveEvents = new InProcessLiveEvents();
  readonly published: LiveEvent[] = [];
  readonly delaySeconds = 1;
  readonly windowSeconds = 4;
  private readonly workflows: ObjectiveReconcileWorkflows;
  private runtime: DbosWorkflowRuntime | undefined;
  private lastInstallationId = 200;
  private stopListening: (() => void) | undefined;

  constructor() {
    this.workflows = new ObjectiveReconcileWorkflows({
      reconcile: this.reconcile,
      orphans: new TrackedObjectiveOrphans({
        orphans: new InMemoryObjectiveOrphans(),
      }),
      announcer: new LiveObjectiveSyncAnnouncer({
        liveEvents: this.liveEvents,
        syncStates: new InMemoryObjectiveRecords(),
        pauses: new InMemoryRateLimitPauses(),
      }),
      refreshDelaySeconds: this.delaySeconds,
      refreshWindowSeconds: this.windowSeconds,
    });
    for (const { provider, event, actions } of objectiveWebhookEvents) {
      this.harness.webhookEvents.register(
        new ObjectiveRefreshHandler({
          provider,
          event,
          actions,
          reconcile: this.reconcile,
          workflows: this.workflows,
        }),
      );
    }
  }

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

    this.stopListening = this.liveEvents.subscribe((event) =>
      this.published.push(event),
    );
    this.harness.module.registerWorkflows();
    this.workflows.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await this.harness.module.activate();
    await this.workflows.activate();
  }

  async stop(): Promise<void> {
    this.reconcile.release();
    this.stopListening?.();
    await this.harness.stop();
    await this.runtime?.shutdown();
  }

  /** A connection for a fresh installation, one that feeds objectives unless `feedsObjectives` is false. */
  async owned(props: { feedsObjectives?: boolean } = {}) {
    this.lastInstallationId += 1;
    const installationId = String(this.lastInstallationId);
    const { id } = await this.harness.connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: { ...acmeInstallation, externalId: installationId },
    });
    if (props.feedsObjectives !== false) {
      this.reconcile.feeding.add(id);
    }
    return { connectionId: id, installationId };
  }

  async send(props: {
    installationId: string;
    delivery: string;
    event: string;
    action: string;
  }): Promise<number> {
    const body = JSON.stringify({
      action: props.action,
      installation: { id: Number(props.installationId) },
    });
    const response = await (
      await this.harness.start()
    ).inject({
      method: 'POST',
      url: '/integrations/github/webhooks',
      headers: {
        'content-type': 'application/json',
        'x-signature': `signed:${body}`,
        'x-delivery': props.delivery,
        'x-event': props.event,
      },
      payload: body,
    });
    return response.statusCode;
  }

  async processed(deliveryId: string) {
    return DBOS.listWorkflows({
      workflowIDs: [`webhook-github-${deliveryId}-1`],
      status: 'SUCCESS',
    });
  }

  readsOf(connectionId: string): string[] {
    return this.reconcile.synced.filter((synced) => synced === connectionId);
  }

  announcedFor(connectionId: string): LiveEvent[] {
    return this.published.filter(
      ({ type, data }) =>
        type === objectivesSyncedEventType &&
        objectivesSyncedEventSchema.safeParse(data).data?.connectionId ===
          connectionId,
    );
  }
}
