import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import { inArray } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { benchMetricRollupTable } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollups-table.ts';
import { DrizzleBenchCommandRepository } from '#src/benches/repositories/bench-commands/bench-command-repository.ts';
import { benchCommandTable } from '#src/benches/repositories/bench-commands/bench-commands-table.ts';
import { DrizzleBenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import { DrizzleBenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { benchStateTable } from '#src/benches/repositories/bench-states/bench-states-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const benchRecordsDatabasePropsSchema = z.object({ url: z.url() });

/** The principals in these tests: the owner, and two benches. */
export const benchIds = {
  owner: '00000000-0000-4000-8000-0000000000a0',
  studioMac: '00000000-0000-4000-8000-0000000000b1',
  otherMac: '00000000-0000-4000-8000-0000000000b2',
  neighbourStudioMac: '00000000-0000-4000-8000-0000000000b3',
} as const;

/** The bench account with the workspace it belongs to, as the repositories take it. */
export class BenchKeys {
  static of(principalId: string) {
    return {
      workspaceId:
        principalId === benchIds.neighbourStudioMac
          ? otherWorkspaceId
          : foundingWorkspaceId,
      principalId,
    };
  }
}

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds the owner and two benches, `studio-mac` and
 * `other-mac`, and no reports.
 */
export class BenchRecordsDatabase {
  readonly database: PostgresDatabase;
  readonly states: DrizzleBenchStateRepository;
  readonly samples: DrizzleBenchMetricSampleRepository;
  readonly rollups: DrizzleBenchMetricRollupRepository;
  readonly commands: DrizzleBenchCommandRepository;

  private constructor(props: z.input<typeof benchRecordsDatabasePropsSchema>) {
    const parsed = benchRecordsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.states = new DrizzleBenchStateRepository({ database: this.database });
    this.samples = new DrizzleBenchMetricSampleRepository({
      database: this.database,
    });
    this.rollups = new DrizzleBenchMetricRollupRepository({
      database: this.database,
    });
    this.commands = new DrizzleBenchCommandRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(benchMetricSampleTable);
    await system.delete(benchMetricRollupTable);
    await system.delete(benchCommandTable);
    await system.delete(benchStateTable);
    await system.delete(serviceProfileTable);
    await system
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(benchIds)));
    await system.insert(userTable).values([
      { id: benchIds.owner, name: 'Ada', email: 'ada@example.com' },
      {
        id: benchIds.studioMac,
        name: 'Studio Mac',
        email: 'studio-mac@example.com',
      },
      {
        id: benchIds.otherMac,
        name: 'Other Mac',
        email: 'other-mac@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system.insert(serviceProfileTable).values([
      {
        principalId: benchIds.studioMac,
        ownerUserId: benchIds.owner,
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        description: 'The desk machine',
      },
      {
        principalId: benchIds.otherMac,
        ownerUserId: benchIds.owner,
        workspaceId: foundingWorkspaceId,
        benchId: 'other-mac',
        description: 'Another desk',
      },
    ]);
  }

  /** Adds a second workspace with a bench of its own that is also called `studio-mac`. */
  async pairNeighbourStudioMac(): Promise<void> {
    const system = this.database.system;
    await system
      .insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'Another workspace' })
      .onConflictDoNothing();
    await system.insert(userTable).values({
      id: benchIds.neighbourStudioMac,
      name: 'Neighbour Studio Mac',
      email: 'neighbour-studio-mac@example.com',
    });
    await system.insert(serviceProfileTable).values({
      principalId: benchIds.neighbourStudioMac,
      ownerUserId: benchIds.owner,
      workspaceId: otherWorkspaceId,
      benchId: 'studio-mac',
      description: 'A desk in another workspace',
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: BenchRecordsDatabase | undefined,
  ): BenchRecordsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<BenchRecordsDatabase> {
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
    const opened = new BenchRecordsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
