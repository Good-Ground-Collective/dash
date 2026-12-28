import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { BenchMetricRollup } from '#src/benches/contracts/bench-metrics.ts';
import { BenchRollupBuckets } from '#src/benches/definitions/bench-rollup-buckets/bench-rollup-buckets.ts';
import { BenchMetricRollupRows } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-rows.ts';
import { benchMetricRollupTable } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollups-table.ts';
import { benchMetricSampleTable } from '#src/benches/repositories/bench-metric-samples/bench-metric-samples-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleBenchMetricRollupRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface BenchMetricRollupRepository {
  /** Writes the rollup of every 5-minute window that ended by `before` and holds a sample not yet rolled up, from all the window's samples, so a late sample lands in a window already written and rewrites it. Marks those samples rolled up at `rolledUpAt`, and answers how many windows it wrote. Safe to run again: with nothing new it writes nothing. */
  rollUpFinished(props: { before: Date; rolledUpAt: Date }): Promise<number>;
  /** The rollups of the workspace's bench with this id whose windows start from `from` up to but not including `before`, oldest first. */
  listStartingBetween(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    before: Date;
  }): Promise<BenchMetricRollup[]>;
  /** Deletes rollups whose window starts before `cutoff`, and answers how many. */
  deleteStartingBefore(props: { cutoff: Date }): Promise<number>;
}

export class DrizzleBenchMetricRollupRepository implements BenchMetricRollupRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleBenchMetricRollupRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleBenchMetricRollupRepositoryPropsSchema.parse(props).database;
  }

  /** One statement, so the samples it marks and the samples it averages are the same snapshot: a sample that lands while it runs is left unmarked for the next run. */
  async rollUpFinished(props: {
    before: Date;
    rolledUpAt: Date;
  }): Promise<number> {
    const result = await this.database.system.execute(sql`
      with marked as (
        update ${benchMetricSampleTable}
        set rolled_up_at = ${props.rolledUpAt}
        where rolled_up_at is null and sampled_at < ${props.before}
        returning service_profile_id, sampled_at
      ), due as (
        select distinct
          service_profile_id,
          date_bin(
            make_interval(secs => ${BenchRollupBuckets.INTERVAL_SECONDS}),
            sampled_at,
            timestamptz '2000-01-01 00:00:00+00'
          ) as bucket_start
        from marked
      )
      insert into ${benchMetricRollupTable} (
        service_profile_id, bucket_start, sample_count,
        cpu_percent_average, cpu_percent_maximum,
        memory_used_average, memory_used_maximum,
        disk_used_average, disk_used_maximum,
        network_in_average, network_in_maximum,
        network_out_average, network_out_maximum
      )
      select
        due.service_profile_id, due.bucket_start, count(*),
        avg(sample.cpu_percent), max(sample.cpu_percent),
        avg(sample.memory_used_bytes), max(sample.memory_used_bytes),
        avg(sample.disk_used_bytes), max(sample.disk_used_bytes),
        avg(sample.network_bytes_in), max(sample.network_bytes_in),
        avg(sample.network_bytes_out), max(sample.network_bytes_out)
      from due
      join ${benchMetricSampleTable} as sample
        on sample.service_profile_id = due.service_profile_id
        and sample.sampled_at >= due.bucket_start
        and sample.sampled_at < due.bucket_start + make_interval(secs => ${BenchRollupBuckets.INTERVAL_SECONDS})
      group by due.service_profile_id, due.bucket_start
      on conflict (service_profile_id, bucket_start) do update set
        sample_count = excluded.sample_count,
        cpu_percent_average = excluded.cpu_percent_average,
        cpu_percent_maximum = excluded.cpu_percent_maximum,
        memory_used_average = excluded.memory_used_average,
        memory_used_maximum = excluded.memory_used_maximum,
        disk_used_average = excluded.disk_used_average,
        disk_used_maximum = excluded.disk_used_maximum,
        network_in_average = excluded.network_in_average,
        network_in_maximum = excluded.network_in_maximum,
        network_out_average = excluded.network_out_average,
        network_out_maximum = excluded.network_out_maximum
    `);
    return result.rowCount ?? 0;
  }

  async listStartingBetween(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    before: Date;
  }): Promise<BenchMetricRollup[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ rollup: benchMetricRollupTable })
        .from(benchMetricRollupTable)
        .innerJoin(
          serviceProfileTable,
          eq(
            serviceProfileTable.principalId,
            benchMetricRollupTable.serviceProfileId,
          ),
        )
        .where(
          and(
            eq(serviceProfileTable.workspaceId, props.workspaceId),
            eq(serviceProfileTable.benchId, props.benchId),
            gte(benchMetricRollupTable.bucketStart, props.from),
            lt(benchMetricRollupTable.bucketStart, props.before),
          ),
        )
        .orderBy(asc(benchMetricRollupTable.bucketStart)),
    );
    return rows.map((row) => BenchMetricRollupRows.rollup(row.rollup));
  }

  async deleteStartingBefore(props: { cutoff: Date }): Promise<number> {
    const deleted = await this.database.system
      .delete(benchMetricRollupTable)
      .where(lt(benchMetricRollupTable.bucketStart, props.cutoff))
      .returning({ bucketStart: benchMetricRollupTable.bucketStart });
    return deleted.length;
  }
}
