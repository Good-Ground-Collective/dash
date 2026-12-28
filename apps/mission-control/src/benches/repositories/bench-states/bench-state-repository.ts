import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  BenchState,
  BenchStateChange,
} from '#src/benches/contracts/bench-state.ts';
import { NotABenchAccountError } from '#src/benches/errors.ts';
import { BenchStateRows } from '#src/benches/repositories/bench-states/bench-state-rows.ts';
import { benchStateTable } from '#src/benches/repositories/bench-states/bench-states-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleBenchStateRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface BenchStateRepository {
  /** Keeps what the report changed, leaves the rest of the bench's state as it was, sets when the bench last reported, and answers the state. The first report of any kind creates the state. */
  update(props: {
    workspaceId: string;
    principalId: string;
    reportedAt: Date;
    change: BenchStateChange;
  }): Promise<BenchState>;
  /** The workspace's bench with this id, or `null` when the workspace has no bench account with it. A bench that never reported answers with empty state. */
  find(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchState | null>;
  /** Every bench account of the workspace, by bench id. */
  list(props: { workspaceId: string }): Promise<BenchState[]>;
}

export class DrizzleBenchStateRepository implements BenchStateRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleBenchStateRepositoryPropsSchema>) {
    this.database =
      drizzleBenchStateRepositoryPropsSchema.parse(props).database;
  }

  async update(props: {
    workspaceId: string;
    principalId: string;
    reportedAt: Date;
    change: BenchStateChange;
  }): Promise<BenchState> {
    const values = {
      ...props.change,
      lastReportedAt: props.reportedAt,
    };
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      await tx
        .insert(benchStateTable)
        .values({ serviceProfileId: props.principalId, ...values })
        .onConflictDoUpdate({
          target: benchStateTable.serviceProfileId,
          set: values,
        });

      const [row] = await this.select(tx).where(
        eq(serviceProfileTable.principalId, props.principalId),
      );
      if (row === undefined) {
        throw new NotABenchAccountError();
      }
      return BenchStateRows.state(row);
    });
  }

  async find(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchState | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      this.select(tx).where(
        and(
          eq(serviceProfileTable.workspaceId, props.workspaceId),
          eq(serviceProfileTable.benchId, props.benchId),
        ),
      ),
    );
    return row === undefined ? null : BenchStateRows.state(row);
  }

  async list(props: { workspaceId: string }): Promise<BenchState[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      this.select(tx)
        .where(
          and(
            eq(serviceProfileTable.workspaceId, props.workspaceId),
            isNotNull(serviceProfileTable.benchId),
          ),
        )
        .orderBy(asc(serviceProfileTable.benchId)),
    );
    return rows.map((row) => BenchStateRows.state(row));
  }

  private select(executor: DatabaseExecutor) {
    return executor
      .select({
        benchId: serviceProfileTable.benchId,
        name: userTable.name,
        hue: serviceProfileTable.hue,
        info: benchStateTable.info,
        processes: benchStateTable.processes,
        harnesses: benchStateTable.harnesses,
        lastReportedAt: benchStateTable.lastReportedAt,
      })
      .from(serviceProfileTable)
      .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId))
      .leftJoin(
        benchStateTable,
        eq(benchStateTable.serviceProfileId, serviceProfileTable.principalId),
      );
  }
}
