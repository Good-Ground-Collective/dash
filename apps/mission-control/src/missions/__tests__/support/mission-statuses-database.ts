import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import pg from 'pg';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { TestClock } from '#src/missions/__tests__/support/test-clock.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { DrizzleMissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';
import { DrizzleMissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const missionStatusesDatabasePropsSchema = z.object({ url: z.url() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds Ada with two benches, Grace with one, and no
 * mission snapshots or stops.
 */
export class MissionStatusesDatabase {
  readonly database: PostgresDatabase;
  readonly statuses: DrizzleMissionStatusRepository;
  readonly stops: DrizzleMissionStopRepository;
  /** The clock the stop repository judges expiry by. */
  readonly clock = new TestClock();

  private constructor(
    props: z.input<typeof missionStatusesDatabasePropsSchema>,
  ) {
    const parsed = missionStatusesDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.statuses = new DrizzleMissionStatusRepository({
      database: this.database,
    });
    this.stops = new DrizzleMissionStopRepository({
      database: this.database,
      now: () => this.clock.now(),
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(missionStopTable);
    await system.delete(missionStatusTable);
    await system.delete(serviceProfileTable);
    await system.delete(userTable);
    await system.insert(userTable).values([
      { id: missionIds.ada, name: 'Ada', email: 'ada@example.com' },
      { id: missionIds.grace, name: 'Grace', email: 'grace@example.com' },
      {
        id: missionIds.deskBench,
        name: 'Desk bench',
        email: 'desk-bench@example.com',
      },
      {
        id: missionIds.spareBench,
        name: 'Spare bench',
        email: 'spare-bench@example.com',
      },
      {
        id: missionIds.graceBench,
        name: 'Grace bench',
        email: 'grace-bench@example.com',
      },
      {
        id: missionIds.elsewhereBench,
        name: 'Elsewhere bench',
        email: 'elsewhere-bench@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system
      .insert(workspaceTable)
      .values({ id: missionIds.otherWorkspace, name: 'Elsewhere' })
      .onConflictDoNothing();
    await this.seedProfiles();
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  private async seedProfiles(): Promise<void> {
    await this.database.system.insert(serviceProfileTable).values([
      {
        principalId: missionIds.deskBench,
        ownerUserId: missionIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'desk-bench',
        description: 'The desk machine',
      },
      {
        principalId: missionIds.spareBench,
        ownerUserId: missionIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'spare-bench',
        description: 'Another desk',
      },
      {
        principalId: missionIds.graceBench,
        ownerUserId: missionIds.grace,
        workspaceId: foundingWorkspaceId,
        benchId: 'grace-bench',
        description: 'Grace’s desk',
      },
      {
        principalId: missionIds.elsewhereBench,
        ownerUserId: missionIds.grace,
        workspaceId: missionIds.otherWorkspace,
        benchId: 'elsewhere-bench',
        description: 'Grace’s desk elsewhere',
      },
    ]);
  }

  /** The test database once the suite has opened it. */
  static required(
    store: MissionStatusesDatabase | undefined,
  ): MissionStatusesDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<MissionStatusesDatabase> {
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
    const opened = new MissionStatusesDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
