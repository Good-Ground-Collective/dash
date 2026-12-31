import { asc } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import type { BenchTask } from '#src/agent-reports/__tests__/support/bench-task.ts';
import { reportIds } from '#src/agent-reports/__tests__/support/agent-report-fixtures.ts';
import { DrizzleAgentReportRepository } from '#src/agent-reports/repositories/agent-reports/agent-report-repository.ts';
import { agentReportTable } from '#src/agent-reports/repositories/agent-reports/agent-reports-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const agentReportsDatabasePropsSchema = z.object({ url: z.url() });

/** The tasks the database holds after a reset, one for each bench. */
export const benchTasks: readonly BenchTask[] = [
  {
    id: reportIds.deskTask,
    workspaceId: foundingWorkspaceId,
    principalId: reportIds.deskBench,
  },
  {
    id: reportIds.shelfTask,
    workspaceId: foundingWorkspaceId,
    principalId: reportIds.shelfBench,
  },
  {
    id: reportIds.elsewhereTask,
    workspaceId: reportIds.otherWorkspace,
    principalId: reportIds.elsewhereBench,
  },
];

const benches = [
  {
    principalId: reportIds.deskBench,
    workspaceId: foundingWorkspaceId,
    benchId: 'desk-bench',
    name: 'Desk bench',
  },
  {
    principalId: reportIds.shelfBench,
    workspaceId: foundingWorkspaceId,
    benchId: 'shelf-bench',
    name: 'Shelf bench',
  },
  {
    principalId: reportIds.elsewhereBench,
    workspaceId: reportIds.otherWorkspace,
    benchId: 'elsewhere-bench',
    name: 'Elsewhere bench',
  },
];

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds Ada, two benches of the founding workspace
 * and one of another, a task for each, and no reports.
 */
export class AgentReportsDatabase {
  readonly database: PostgresDatabase;
  readonly reports: DrizzleAgentReportRepository;

  private constructor(props: z.input<typeof agentReportsDatabasePropsSchema>) {
    const parsed = agentReportsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.reports = new DrizzleAgentReportRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    await this.clear();
    await this.seed();
  }

  /** Every stored report of every workspace, by id. A link that was cleared reads as `null`. */
  async stored() {
    return this.database.system
      .select()
      .from(agentReportTable)
      .orderBy(asc(agentReportTable.id));
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  private async clear(): Promise<void> {
    const system = this.database.system;
    await system.delete(agentReportTable);
    await system.delete(taskTable);
    await system.delete(researchThreadTable);
    await system.delete(serviceProfileTable);
    await system.delete(userTable);
  }

  private async seed(): Promise<void> {
    const system = this.database.system;
    await system.insert(userTable).values([
      { id: reportIds.ada, name: 'Ada', email: 'ada@example.com' },
      ...benches.map(({ principalId, name, benchId }) => ({
        id: principalId,
        name,
        email: `${benchId}@example.com`,
      })),
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system
      .insert(workspaceTable)
      .values({ id: reportIds.otherWorkspace, name: 'Elsewhere' })
      .onConflictDoNothing();
    await system.insert(serviceProfileTable).values(
      benches.map(({ principalId, workspaceId, benchId, name }) => ({
        principalId,
        workspaceId,
        benchId,
        ownerUserId: reportIds.ada,
        description: name,
      })),
    );
    for (const task of benchTasks) {
      await this.insertTask(task);
    }
  }

  private async insertTask(task: BenchTask): Promise<void> {
    const [thread] = await this.database.system
      .insert(researchThreadTable)
      .values({
        workspaceId: task.workspaceId,
        ownerUserId: reportIds.ada,
        title: 'A thread',
      })
      .returning({ id: researchThreadTable.id });
    await this.database.system.insert(taskTable).values({
      id: task.id,
      workspaceId: task.workspaceId,
      threadId: z.uuid().parse(thread?.id),
      origin: 'follow_up',
      ownerUserId: reportIds.ada,
      serviceProfileId: task.principalId,
      benchName: 'bench',
      kind: 'research',
      question: 'And then?',
    });
  }

  /** The test database once the suite has opened it. */
  static required(
    store: AgentReportsDatabase | undefined,
  ): AgentReportsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<AgentReportsDatabase> {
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
    const opened = new AgentReportsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
