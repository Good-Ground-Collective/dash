import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';

import type { BenchCommandRecord } from '#src/benches/contracts/bench-command.ts';
import type { BenchCommandStatus } from '#src/benches/definitions/bench-command-statuses/bench-command-statuses.ts';
import { BenchCommandRaceError } from '#src/benches/errors.ts';
import { BenchCommandRows } from '#src/benches/repositories/bench-commands/bench-command-rows.ts';
import { benchCommandTable } from '#src/benches/repositories/bench-commands/bench-commands-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleBenchCommandRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** How a bench's daemon ended an update. */
export type BenchCommandEnding = Extract<
  BenchCommandStatus,
  'succeeded' | 'failed' | 'deferred'
>;

export interface BenchCommandRepository {
  /** Records that a person asked the bench to update the harness at `requestedAt`, and answers the record. A bench has one unfinished update per harness, so asking again while one is pending or running answers that one, unless it was requested before `abandonedBefore`: that one is ended as failed, unanswered, at `requestedAt`, and the new request is recorded in its place. `requestedAt` and `abandonedBefore` come from the same clock, so the cutoff compares times that clock wrote. */
  request(props: {
    workspaceId: string;
    principalId: string;
    harnessId: string;
    requestedByUserId: string;
    requestedAt: Date;
    abandonedBefore: Date;
  }): Promise<BenchCommandRecord>;
  /** Marks every pending update of the bench as running, and answers all its unfinished ones, oldest first. */
  claimUnfinished(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<BenchCommandRecord[]>;
  /** Ends an unfinished update of the bench and answers it, or answers `null` when the bench has no unfinished update with that id for that harness. */
  complete(props: {
    workspaceId: string;
    principalId: string;
    commandId: string;
    harnessId: string;
    ending: BenchCommandEnding;
    exitStatus: number | null;
    outputTail: string;
    versionAfter: string | null;
    completedAt: Date;
  }): Promise<BenchCommandRecord | null>;
  /** The most recent update of each harness the bench was asked to update. */
  latestPerHarness(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<BenchCommandRecord[]>;
}

export class DrizzleBenchCommandRepository implements BenchCommandRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleBenchCommandRepositoryPropsSchema>) {
    this.database =
      drizzleBenchCommandRepositoryPropsSchema.parse(props).database;
  }

  async request(props: {
    workspaceId: string;
    principalId: string;
    harnessId: string;
    requestedByUserId: string;
    requestedAt: Date;
    abandonedBefore: Date;
  }): Promise<BenchCommandRecord> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      await tx
        .update(benchCommandTable)
        .set({
          status: 'failed',
          outputTail: 'The bench never answered this update.',
          completedAt: props.requestedAt,
        })
        .where(
          and(
            eq(benchCommandTable.serviceProfileId, props.principalId),
            eq(benchCommandTable.harnessId, props.harnessId),
            inArray(benchCommandTable.status, ['pending', 'running']),
            lt(benchCommandTable.requestedAt, props.abandonedBefore),
          ),
        );

      const [created] = await tx
        .insert(benchCommandTable)
        .values({
          serviceProfileId: props.principalId,
          harnessId: props.harnessId,
          requestedByUserId: props.requestedByUserId,
          requestedAt: props.requestedAt,
        })
        .onConflictDoNothing()
        .returning();
      if (created !== undefined) {
        return BenchCommandRows.record(created);
      }

      const [existing] = await tx
        .select()
        .from(benchCommandTable)
        .where(
          and(
            eq(benchCommandTable.serviceProfileId, props.principalId),
            eq(benchCommandTable.harnessId, props.harnessId),
            inArray(benchCommandTable.status, ['pending', 'running']),
          ),
        );
      if (existing === undefined) {
        throw new BenchCommandRaceError();
      }
      return BenchCommandRows.record(existing);
    });
  }

  async claimUnfinished(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<BenchCommandRecord[]> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      await tx
        .update(benchCommandTable)
        .set({ status: 'running', claimedAt: new Date() })
        .where(
          and(
            eq(benchCommandTable.serviceProfileId, props.principalId),
            eq(benchCommandTable.status, 'pending'),
          ),
        );

      const rows = await tx
        .select()
        .from(benchCommandTable)
        .where(
          and(
            eq(benchCommandTable.serviceProfileId, props.principalId),
            eq(benchCommandTable.status, 'running'),
          ),
        )
        .orderBy(asc(benchCommandTable.requestedAt));
      return rows.map((row) => BenchCommandRows.record(row));
    });
  }

  async complete(props: {
    workspaceId: string;
    principalId: string;
    commandId: string;
    harnessId: string;
    ending: BenchCommandEnding;
    exitStatus: number | null;
    outputTail: string;
    versionAfter: string | null;
    completedAt: Date;
  }): Promise<BenchCommandRecord | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(benchCommandTable)
        .set({
          status: props.ending,
          exitStatus: props.exitStatus,
          outputTail: props.outputTail,
          versionAfter: props.versionAfter,
          completedAt: props.completedAt,
        })
        .where(
          and(
            eq(benchCommandTable.id, props.commandId),
            eq(benchCommandTable.serviceProfileId, props.principalId),
            eq(benchCommandTable.harnessId, props.harnessId),
            inArray(benchCommandTable.status, ['pending', 'running']),
          ),
        )
        .returning(),
    );
    return row === undefined ? null : BenchCommandRows.record(row);
  }

  async latestPerHarness(props: {
    workspaceId: string;
    principalId: string;
  }): Promise<BenchCommandRecord[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .selectDistinctOn([benchCommandTable.harnessId])
        .from(benchCommandTable)
        .where(eq(benchCommandTable.serviceProfileId, props.principalId))
        .orderBy(
          asc(benchCommandTable.harnessId),
          desc(benchCommandTable.requestedAt),
        ),
    );
    return rows.map((row) => BenchCommandRows.record(row));
  }
}
