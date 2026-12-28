import { inArray } from 'drizzle-orm';
import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { connectionProjectsTokenTable } from '#src/connections/repositories/projects-tokens/projects-tokens-table.ts';
import {
  adaId,
  graceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { trackerMappingTable } from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { DrizzleObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { DrizzleObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada, Grace and Ada's owned acme connection, reset
 * before each test.
 */
export class ObjectiveRecordsDatabase {
  readonly database: PostgresDatabase;
  readonly reader: DrizzleObjectiveRecordReader;
  readonly writer: DrizzleObjectiveRecordWriter;
  readonly overlays: DrizzleObjectiveOverlayRepository;
  readonly orphans: DrizzleObjectiveOrphanRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    this.reader = new DrizzleObjectiveRecordReader({ database: this.database });
    this.writer = new DrizzleObjectiveRecordWriter({ database: this.database });
    this.overlays = new DrizzleObjectiveOverlayRepository({
      database: this.database,
    });
    this.orphans = new DrizzleObjectiveOrphanRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system
      .delete(connectionTable)
      .where(inArray(connectionTable.provider, ['github', 'jira']));
    await system.delete(objectiveOverlayOrphanTable);
    await system.delete(objectiveOverlayTable);
    await system.delete(trackerMappingTable);
    await system
      .delete(userTable)
      .where(inArray(userTable.id, [adaId, graceId]));
    await system.insert(userTable).values([
      { id: adaId, name: 'Ada', email: 'ada@example.com' },
      { id: graceId, name: 'Grace', email: 'grace@example.com' },
    ]);
    await SeededConnection.in(this.database, {
      id: ownedId,
      provider: 'github',
      kind: 'owned',
      installationId: '42',
      accountExternalId: '9919',
      accountLogin: 'acme',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme',
      settingsUrl:
        'https://github.com/organizations/acme/settings/installations/42',
      repositorySelection: 'selected',
      connectedBy: adaId,
    });
  }

  /** Installs the app on Ada's personal account, which Dash reads objectives from only once it holds a Projects token. */
  async addPersonalConnection(): Promise<void> {
    await SeededConnection.in(this.database, {
      id: personalId,
      provider: 'github',
      kind: 'owned',
      installationId: '43',
      accountExternalId: '9920',
      accountLogin: 'ada',
      accountKind: 'user',
      accountUrl: 'https://github.com/ada',
      settingsUrl: 'https://github.com/settings/installations/43',
      repositorySelection: 'all',
      connectedBy: adaId,
    });
  }

  /** Installs the app on the `beta` organisation for Grace, in `workspaceId`. A second one needs an `installationId` of its own. */
  async addGracesConnection(props: {
    id: string;
    workspaceId: string;
    installationId?: string;
  }): Promise<void> {
    const installationId = props.installationId ?? '44';

    await SeededConnection.in(this.database, {
      id: props.id,
      workspaceId: props.workspaceId,
      provider: 'github',
      kind: 'owned',
      installationId,
      accountExternalId: `99${installationId}`,
      accountLogin: 'beta',
      accountKind: 'organization',
      accountUrl: 'https://github.com/beta',
      settingsUrl:
        'https://github.com/organizations/beta/settings/installations/44',
      repositorySelection: 'all',
      connectedBy: graceId,
    });
  }

  /** Stores Ada's Jira site as the connections module does: a `guest` connection with its credential, unless `withCredential` is false. */
  async addJiraSite(props: {
    id: string;
    withCredential?: boolean;
    email?: string;
  }) {
    await SeededConnection.in(this.database, {
      id: props.id,
      provider: 'jira',
      kind: 'guest',
      accountExternalId: `account-${props.id}`,
      accountLogin: 'Ada Example',
      accountKind: 'user',
      accountUrl: 'https://acme.atlassian.net',
      connectedBy: adaId,
    });
    if (props.withCredential !== false) {
      await this.database.system.insert(connectionJiraCredentialTable).values({
        connectionId: props.id,
        workspaceId: foundingWorkspaceId,
        connectedBy: adaId,
        site: 'acme.atlassian.net',
        email: props.email ?? 'ada@example.com',
        sealedToken: 'v1.sealed.for.test',
        lastFour: '6789',
      });
    }
  }

  /** Gives Ada's personal connection a stored Projects token. */
  async addProjectsToken(): Promise<void> {
    await this.database.system.insert(connectionProjectsTokenTable).values({
      connectionId: personalId,
      sealedToken: 'v1.sealed.for.test',
      lastFour: '6789',
      scopes: ['read:project'],
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: ObjectiveRecordsDatabase | undefined,
  ): ObjectiveRecordsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<ObjectiveRecordsDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const opened = new ObjectiveRecordsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
