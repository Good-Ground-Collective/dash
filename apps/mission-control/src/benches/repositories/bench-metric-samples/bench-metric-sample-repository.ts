import { and, asc, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { BenchMetricSample } from '#src/benches/contracts/bench-metrics.ts';
import { BenchMetricSampleRows } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-rows.ts';
import { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleBenchMetricSampleRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface BenchMetricSampleRepository {
  /** Stores a sample unless the bench already stored one with the same `sampledAt`, which a daemon resending after an outage does. */
  record(props: {
    workspaceId: string;
    principalId: string;
    sample: BenchMetricSample;
  }): Promise<'created' | 'duplicate'>;
  /** When the newest sample stored for the bench account was taken, or `null` when it has none. */
  latestSampledAt(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<Date | null>;
  /** The samples of the workspace's bench with this id taken from `from` to `until`, both included, oldest first. */
  listBetween(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    until: Date;
  }): Promise<BenchMetricSample[]>;
  /** Deletes samples taken before `cutoff`, and answers how many. */
  deleteSampledBefore(props: { cutoff: Date }): Promise<number>;
}

export class DrizzleBenchMetricSampleRepository implements BenchMetricSampleRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleBenchMetricSampleRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleBenchMetricSampleRepositoryPropsSchema.parse(props).database;
  }

  async record(props: {
    workspaceId: string;
    principalId: string;
    sample: BenchMetricSample;
  }): Promise<'created' | 'duplicate'> {
    const inserted = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(benchMetricSampleTable)
        .values({
          ...BenchMetricSampleRows.row(props),
          workspaceId: sql`(select ${serviceProfileTable.workspaceId} from ${serviceProfileTable} where ${serviceProfileTable.principalId} = ${props.principalId})`,
        })
        .onConflictDoNothing({
          target: [
            benchMetricSampleTable.serviceProfileId,
            benchMetricSampleTable.sampledAt,
          ],
        })
        .returning({ sampledAt: benchMetricSampleTable.sampledAt }),
    );
    return inserted.length === 0 ? 'duplicate' : 'created';
  }

  async latestSampledAt(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<Date | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ sampledAt: benchMetricSampleTable.sampledAt })
        .from(benchMetricSampleTable)
        .where(eq(benchMetricSampleTable.serviceProfileId, props.principalId))
        .orderBy(desc(benchMetricSampleTable.sampledAt))
        .limit(1),
    );
    return row?.sampledAt ?? null;
  }

  async listBetween(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    until: Date;
  }): Promise<BenchMetricSample[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ sample: benchMetricSampleTable })
        .from(benchMetricSampleTable)
        .innerJoin(
          serviceProfileTable,
          eq(
            serviceProfileTable.principalId,
            benchMetricSampleTable.serviceProfileId,
          ),
        )
        .where(
          and(
            eq(serviceProfileTable.workspaceId, props.workspaceId),
            eq(serviceProfileTable.benchId, props.benchId),
            gte(benchMetricSampleTable.sampledAt, props.from),
            lte(benchMetricSampleTable.sampledAt, props.until),
          ),
        )
        .orderBy(asc(benchMetricSampleTable.sampledAt)),
    );
    return rows.map((row) => BenchMetricSampleRows.sample(row.sample));
  }

  async deleteSampledBefore(props: { cutoff: Date }): Promise<number> {
    const deleted = await this.database.system
      .delete(benchMetricSampleTable)
      .where(lt(benchMetricSampleTable.sampledAt, props.cutoff))
      .returning({ sampledAt: benchMetricSampleTable.sampledAt });
    return deleted.length;
  }
}
