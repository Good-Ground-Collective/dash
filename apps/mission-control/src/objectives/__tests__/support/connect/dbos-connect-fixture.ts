import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  linusId,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
  thumbnailOrigin,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { TrackedFieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/** The real reader, except that the scheduled reconcile finds nothing due, so only a connect starts reads even when a quarter hour passes mid-test. */
class NothingDueRecordReader extends DrizzleObjectiveRecordReader {
  override async syncTargets(
    props: Parameters<DrizzleObjectiveRecordReader['syncTargets']>[0],
  ) {
    return props.connectionId === undefined && props.workspaceId === undefined
      ? []
      : super.syncTargets(props);
  }
}

/** The connections a connect is told apart by: two never read, added by different people, one read moments ago, and one never read in another workspace. */
export const connectedSources = {
  adas: ownedId,
  colleagues: '10000000-0000-4000-8000-0000000000c1',
  justRead: '10000000-0000-4000-8000-0000000000c2',
  elsewhere: '10000000-0000-4000-8000-0000000000c3',
};

/**
 * The objectives module on DBOS over a migrated Postgres of its own, holding the connections of
 * `connectedSources`. Its tracker only records which connection it was asked to read.
 */
export class DbosConnectFixture {
  readonly read: string[] = [];
  private store: ObjectiveRecordsDatabase | undefined;
  private runtime: DbosWorkflowRuntime | undefined;
  private connectModule: ObjectivesModule | undefined;

  async launch(props: { databaseUrl: string; database: string }) {
    const workflowDatabase = `${props.database}_workflows`;
    const server = new pg.Client({ connectionString: props.databaseUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists ${workflowDatabase} with (force)`,
      );
    } finally {
      await server.end();
    }
    const url = new URL(props.databaseUrl);
    url.pathname = `/${workflowDatabase}`;

    this.store = await ObjectiveRecordsDatabase.open({
      serverUrl: props.databaseUrl,
      name: props.database,
    });
    await this.seed(this.store);
    this.connectModule = this.objectivesModule(this.store);
    this.connectModule.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await this.connectModule.activate();
  }

  async connect(props: { userId: string; workspaceId: string }): Promise<void> {
    await this.connectModule?.connected({ provider: 'github', ...props });
  }

  /** The connection each workflow of `workflowName` was started for, with the workflow's status. */
  async workflowsOf(workflowName: string) {
    const workflows = await DBOS.listWorkflows({ workflowName });
    return workflows.map(({ input, status }) => ({
      connectionId: String(input?.[0]),
      status,
    }));
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
    await this.store?.close();
  }

  private async seed(store: ObjectiveRecordsDatabase): Promise<void> {
    await store.reset();
    await store.database.orm
      .insert(userTable)
      .values({ id: linusId, name: 'Linus', email: 'linus@example.com' })
      .onConflictDoNothing();
    for (const [index, connection] of [
      { id: connectedSources.colleagues, connectedBy: linusId },
      { id: connectedSources.justRead, connectedBy: adaId },
      {
        id: connectedSources.elsewhere,
        connectedBy: linusId,
        workspaceId: otherWorkspaceId,
      },
    ].entries()) {
      await SeededConnection.in(store.database, {
        ...connection,
        provider: 'github',
        kind: 'owned',
        installationId: String(500 + index),
        accountExternalId: String(9500 + index),
        accountLogin: `org-${index}`,
        accountKind: 'organization',
        accountUrl: `https://github.com/org-${index}`,
        settingsUrl: `https://github.com/organizations/org-${index}/settings`,
        repositorySelection: 'all',
      });
    }
    await store.writer.recordFailure({
      connectionId: connectedSources.justRead,
      error: 'Reading the tracker failed.',
      attemptedAt: new Date(),
    });
  }

  private objectivesModule(store: ObjectiveRecordsDatabase): ObjectivesModule {
    const identity = { session: async () => null };
    const workspaces = new InMemoryWorkspaces({
      members: [
        {
          workspaceId: foundingWorkspaceId,
          userId: adaId,
          role: 'owner',
          lastUsedAt: null,
          createdAt: fixedNow,
        },
      ],
    });
    const { database } = store;
    return new ObjectivesModule({
      ...ObjectivesModule.storedIn({ database }),
      identity,
      workspaces,
      authorization: new RoleBasedWorkspaceAuthorization({
        identity,
        workspaces,
      }),
      reader: new NothingDueRecordReader({ database }),
      writer: store.writer,
      overlays: store.overlays,
      tracking: new ObjectiveTracking({
        trackers: [
          {
            provider: 'github',
            tracker: {
              read: async ({ connectionId }) => {
                this.read.push(connectionId);
                return ObjectivesFixtures.snapshot();
              },
            },
          },
        ],
        pauses: new InMemoryRateLimitPauses(),
      }),
      fieldMapping: new TrackedFieldMappingFields({ sources: [] }),
      liveEvents: new InProcessLiveEvents(),
      thumbnailOrigin,
    });
  }
}
