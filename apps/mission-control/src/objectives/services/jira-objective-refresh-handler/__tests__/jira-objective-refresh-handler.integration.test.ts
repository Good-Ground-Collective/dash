import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import {
  ConnectionsHarness,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { FakeSiteWebhooks } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { JiraReconciling } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { jiraObjectiveWebhookEvents } from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
import { JiraObjectiveRefreshHandler } from '#src/objectives/services/jira-objective-refresh-handler/jira-objective-refresh-handler.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const databaseName = 'dash_test_jira_objective_refresh';
const site = 'acme.atlassian.net';
const secret = 'synthetic-webhook-secret';
const adas = '10000000-0000-4000-8000-0000000000b1';
const graces = '10000000-0000-4000-8000-0000000000b2';

const harness = new ConnectionsHarness();
const jira = new JiraReconciling();
const workflows = new ObjectiveReconcileWorkflows({
  reconcile: jira.reconcile,
  orphans: new TrackedObjectiveOrphans({
    orphans: new InMemoryObjectiveOrphans(),
  }),
  announcer: new LiveObjectiveSyncAnnouncer({
    liveEvents: new InProcessLiveEvents(),
    syncStates: jira.records,
    pauses: jira.pauses,
  }),
});
let runtime: DbosWorkflowRuntime | undefined;

class JiraSite {
  static follow(props: {
    connectionId: string;
    workspaceId?: string;
    site?: string;
  }): void {
    jira.records.add(
      ObjectivesFixtures.target({
        connectionId: props.connectionId,
        workspaceId: props.workspaceId ?? foundingWorkspaceId,
        provider: 'jira',
        installationId: null,
      }),
      { site: props.site ?? site },
    );
  }

  static async launch(serverUrl: string): Promise<void> {
    const server = new pg.Client({ connectionString: serverUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists ${databaseName} with (force)`,
      );
    } finally {
      await server.end();
    }
    const url = new URL(serverUrl);
    url.pathname = `/${databaseName}`;

    for (const event of jiraObjectiveWebhookEvents) {
      harness.webhookEvents.register(
        new JiraObjectiveRefreshHandler({
          event,
          webhooks: harness.jiraWebhookRows,
          reconcile: jira.reconcile,
          workflows,
        }),
      );
    }
    harness.module.registerWorkflows();
    workflows.registerWorkflows();
    runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await runtime.launch();
    await harness.module.activate();
    await workflows.activate();
  }

  /** Posts a signed `jira:issue_updated` to the site's webhook in the founding workspace. */
  static async reportChange(): Promise<{ status: number; hookId: string }> {
    const held = await harness.jiraWebhookVault.hold({
      workspaceId: foundingWorkspaceId,
      site,
      secret,
    });
    const hookId = held?.hookId ?? '';
    const body = JSON.stringify({ webhookEvent: 'jira:issue_updated' });
    const app = await harness.start();
    const response = await app.inject({
      method: 'POST',
      url: `/integrations/jira/webhooks/${hookId}`,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature': FakeSiteWebhooks.sign({ secret, text: body }),
        'x-atlassian-webhook-identifier': 'changed-1',
      },
      payload: body,
    });
    return { status: response.statusCode, hookId };
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    await JiraSite.launch(databaseUrl);
  }
});

afterAll(async () => {
  vi.restoreAllMocks();
  await harness.stop();
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)('Jira objective refresh on DBOS', () => {
  it('asks for a refresh of both connections on the site, and no others', async () => {
    const requestRefresh = vi.spyOn(workflows, 'requestRefresh');
    JiraSite.follow({ connectionId: adas });
    JiraSite.follow({ connectionId: graces, site: 'ACME.atlassian.net' });
    JiraSite.follow({
      connectionId: '10000000-0000-4000-8000-0000000000b3',
      workspaceId: graceWorkspaceId,
    });
    JiraSite.follow({
      connectionId: '10000000-0000-4000-8000-0000000000b4',
      site: 'other.atlassian.net',
    });

    const { status, hookId } = await JiraSite.reportChange();

    expect(status).toBe(200);
    await vi.waitFor(
      async () => {
        expect(
          await DBOS.listWorkflows({
            workflowIDs: [`webhook-jira-${hookId}:changed-1-1`],
            status: 'SUCCESS',
          }),
        ).toHaveLength(1);
      },
      { timeout: 15_000, interval: 100 },
    );
    expect(requestRefresh.mock.calls).toHaveLength(2);
    expect(requestRefresh.mock.calls).toEqual(
      expect.arrayContaining([
        [{ connectionId: adas }],
        [{ connectionId: graces }],
      ]),
    );
  }, 30_000);
});
