import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';

import {
  type SeenTrackerValue,
  type TrackerMapping,
  type TrackerMappingProvider,
  type TrackerMappingStage,
  trackerMappingStages,
  type TrackerMappingSummary,
  type TrackerStageValues,
  type TrackerValueSource,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import {
  TrackerStageSourceConflictError,
  TrackerValueAlreadyMappedError,
} from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import { JoinedTransaction } from '#src/objectives/repositories/joined-transactions/joined-transaction.ts';
import { stageValuePlacedSchema } from '#src/objectives/repositories/tracker-mappings/stage-value-placed-schema.ts';
import {
  DrizzleTrackerFieldRepository,
  type TrackerFieldRepository,
} from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import {
  trackerMappingSeenValueTable,
  trackerMappingStageValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { TrackerMappingSummaries } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-summaries.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/**
 * The mapping each workspace keeps for a GitHub organization or Jira space. Every member of the
 * workspace shares it, so a caller resolves a mapping id through its own workspace.
 */
export interface TrackerMappingRepository extends TrackerFieldRepository {
  findOrCreate(props: {
    workspaceId: string;
    provider: TrackerMappingProvider;
    scopeKey: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerMapping>;
  /** Keeps what the tracker calls the mapping's scope, replacing an earlier name. */
  recordScopeName(props: {
    workspaceId: string;
    mappingId: string;
    name: string;
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The workspace’s mappings, by scope key. */
  list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]>;
  /** Every value reads have met in the mapping’s scope, priority values included, by value. */
  seenValues(props: {
    workspaceId: string;
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<SeenTrackerValue[]>;
  /** The mapping’s rows that hold a value, furthest-along stage last. */
  stageValues(props: {
    workspaceId: string;
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerStageValues[]>;
  /**
   * Replaces the values of one stage row. A row keeps one source until it is emptied, so other
   * values from a second source throw `TrackerStageSourceConflictError`. A value another row
   * holds throws `TrackerValueAlreadyMappedError`. Either way the row is left as it was.
   */
  setStage(props: {
    workspaceId: string;
    mappingId: string;
    stage: TrackerMappingStage;
    source: TrackerValueSource;
    values: readonly string[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /**
   * Remembers the values a read met, replacing each one's ticket count and last seen time. A
   * priority value met for the first time is placed in its default P row, if it has one.
   */
  recordSeen(props: {
    workspaceId: string;
    mappingId: string;
    values: readonly SeenTrackerValue[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
}

const mappingColumns = {
  id: trackerMappingTable.id,
  workspaceId: trackerMappingTable.workspaceId,
  provider: trackerMappingTable.provider,
  scopeKey: trackerMappingTable.scopeKey,
};

export class DrizzleTrackerMappingRepository
  extends DrizzleTrackerFieldRepository
  implements TrackerMappingRepository
{
  async findOrCreate(props: {
    workspaceId: string;
    provider: TrackerMappingProvider;
    scopeKey: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerMapping> {
    return JoinedTransaction.run({
      ...props,
      database: this.database,
      work: (executor) => this.storedOrCreated(executor, props),
    });
  }

  async recordScopeName(props: {
    workspaceId: string;
    mappingId: string;
    name: string;
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { scopeName } = trackerMappingTable;
    await JoinedTransaction.run({
      ...props,
      database: this.database,
      work: (executor) =>
        executor
          .update(trackerMappingTable)
          .set({ scopeName: props.name })
          .where(
            and(
              eq(trackerMappingTable.id, props.mappingId),
              or(isNull(scopeName), ne(scopeName, props.name)),
            ),
          ),
    });
  }

  async list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      TrackerMappingSummaries.of(tx, props.workspaceId),
    );
  }

  async seenValues(props: {
    workspaceId: string;
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<SeenTrackerValue[]> {
    const seen = trackerMappingSeenValueTable;
    return JoinedTransaction.run({
      ...props,
      database: this.database,
      work: (executor) =>
        executor
          .select({
            kind: seen.kind,
            value: seen.value,
            ticketCount: seen.ticketCount,
          })
          .from(seen)
          .where(eq(seen.mappingId, props.mappingId))
          .orderBy(asc(seen.value), asc(seen.kind)),
    });
  }

  async stageValues(props: {
    workspaceId: string;
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerStageValues[]> {
    const rows = await JoinedTransaction.run({
      ...props,
      database: this.database,
      work: (executor) =>
        executor
          .select()
          .from(trackerMappingStageValueTable)
          .where(eq(trackerMappingStageValueTable.mappingId, props.mappingId))
          .orderBy(asc(trackerMappingStageValueTable.value)),
    });

    return trackerMappingStages.flatMap((stage) => {
      const held = rows.filter((row) => row.stage === stage);
      const [first] = held;
      return first === undefined
        ? []
        : [{ stage, source: first.source, values: held.map((r) => r.value) }];
    });
  }

  async setStage(props: {
    workspaceId: string;
    mappingId: string;
    stage: TrackerMappingStage;
    source: TrackerValueSource;
    values: readonly string[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { mappingId, stage, source } = props;
    const values = [...new Set(props.values)];
    const inRow = and(
      eq(trackerMappingStageValueTable.mappingId, mappingId),
      eq(trackerMappingStageValueTable.stage, stage),
    );

    try {
      await JoinedTransaction.isolated({
        ...props,
        database: this.database,
        work: async (transaction) => {
          await transaction
            .update(trackerMappingTable)
            .set({ updatedAt: new Date() })
            .where(eq(trackerMappingTable.id, mappingId));
          const [held] = await transaction
            .select({ source: trackerMappingStageValueTable.source })
            .from(trackerMappingStageValueTable)
            .where(inRow)
            .limit(1);
          if (
            values.length > 0 &&
            held !== undefined &&
            held.source !== source
          ) {
            throw new TrackerStageSourceConflictError({
              stage,
              source: held.source,
            });
          }

          await transaction.delete(trackerMappingStageValueTable).where(inRow);
          if (values.length > 0) {
            await transaction
              .insert(trackerMappingStageValueTable)
              .values(
                values.map((value) => ({ mappingId, stage, source, value })),
              );
          }
        },
      });
    } catch (error) {
      if (stageValuePlacedSchema.safeParse(error).success) {
        throw new TrackerValueAlreadyMappedError({ cause: error });
      }
      throw error;
    }
  }

  async recordSeen(props: {
    workspaceId: string;
    mappingId: string;
    values: readonly SeenTrackerValue[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const distinct = new Map(
      props.values.map(({ kind, value, ticketCount }) => [
        JSON.stringify([kind, value]),
        { mappingId: props.mappingId, kind, value, ticketCount },
      ]),
    );
    if (distinct.size === 0) {
      return;
    }

    const inKeyOrder = [...distinct]
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([, row]) => row);
    await JoinedTransaction.run({
      ...props,
      database: this.database,
      work: async (transaction) => {
        await this.placeUnseen({ values: inKeyOrder, transaction });
        await transaction
          .insert(trackerMappingSeenValueTable)
          .values(inKeyOrder)
          .onConflictDoUpdate({
            target: [
              trackerMappingSeenValueTable.mappingId,
              trackerMappingSeenValueTable.kind,
              trackerMappingSeenValueTable.value,
            ],
            set: {
              ticketCount: sql`excluded.ticket_count`,
              lastSeenAt: sql`excluded.last_seen_at`,
            },
          });
      },
    });
  }

  private async storedOrCreated(
    executor: Transaction,
    props: {
      workspaceId: string;
      provider: TrackerMappingProvider;
      scopeKey: string;
    },
  ): Promise<TrackerMapping> {
    const { workspaceId, provider, scopeKey } = props;
    const stored = () =>
      executor
        .select(mappingColumns)
        .from(trackerMappingTable)
        .where(
          and(
            eq(trackerMappingTable.workspaceId, workspaceId),
            eq(trackerMappingTable.scopeKey, scopeKey),
          ),
        );
    const [found] = await stored();
    if (found !== undefined) {
      return found;
    }

    await executor
      .insert(trackerMappingTable)
      .values({ workspaceId, provider, scopeKey })
      .onConflictDoNothing();
    const [created] = await stored();
    // SAFETY: the insert above leaves a row for this workspace and scope key.
    return created!;
  }
}
