import {
  and,
  asc,
  count,
  eq,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';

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
    mappingId: string;
    name: string;
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The workspace’s mappings, by scope key. */
  list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]>;
  /** Every value reads have met in the mapping’s scope, priority values included, by value. */
  seenValues(props: {
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<SeenTrackerValue[]>;
  /** The mapping’s rows that hold a value, furthest-along stage last. */
  stageValues(props: {
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerStageValues[]>;
  /**
   * Replaces the values of one stage row. A row keeps one source until it is emptied, so other
   * values from a second source throw `TrackerStageSourceConflictError`. A value another row
   * holds throws `TrackerValueAlreadyMappedError`. Either way the row is left as it was.
   */
  setStage(props: {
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
    const { workspaceId, provider, scopeKey } = props;
    const executor = props.transaction ?? this.database.orm;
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

  async recordScopeName(props: {
    mappingId: string;
    name: string;
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { scopeName } = trackerMappingTable;
    await (props.transaction ?? this.database.orm)
      .update(trackerMappingTable)
      .set({ scopeName: props.name })
      .where(
        and(
          eq(trackerMappingTable.id, props.mappingId),
          or(isNull(scopeName), ne(scopeName, props.name)),
        ),
      );
  }

  async list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]> {
    const seen = trackerMappingSeenValueTable;
    const placed = trackerMappingStageValueTable;
    const isPlaced = this.database.orm
      .select({ placed: sql`1` })
      .from(placed)
      .where(
        and(
          eq(placed.mappingId, seen.mappingId),
          sql`${placed.source} = ${seen.kind}`,
          eq(placed.value, seen.value),
        ),
      );

    return this.database.orm
      .select({
        id: trackerMappingTable.id,
        provider: trackerMappingTable.provider,
        scopeKey: trackerMappingTable.scopeKey,
        scopeName: trackerMappingTable.scopeName,
        unmappedCount: count(seen.value),
      })
      .from(trackerMappingTable)
      .leftJoin(
        seen,
        and(
          eq(seen.mappingId, trackerMappingTable.id),
          ne(seen.kind, 'priority'),
          notExists(isPlaced),
        ),
      )
      .where(eq(trackerMappingTable.workspaceId, props.workspaceId))
      .groupBy(trackerMappingTable.id)
      .orderBy(asc(trackerMappingTable.scopeKey));
  }

  async seenValues(props: {
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<SeenTrackerValue[]> {
    const seen = trackerMappingSeenValueTable;
    return (props.transaction ?? this.database.orm)
      .select({
        kind: seen.kind,
        value: seen.value,
        ticketCount: seen.ticketCount,
      })
      .from(seen)
      .where(eq(seen.mappingId, props.mappingId))
      .orderBy(asc(seen.value), asc(seen.kind));
  }

  async stageValues(props: {
    mappingId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerStageValues[]> {
    const rows = await (props.transaction ?? this.database.orm)
      .select()
      .from(trackerMappingStageValueTable)
      .where(eq(trackerMappingStageValueTable.mappingId, props.mappingId))
      .orderBy(asc(trackerMappingStageValueTable.value));

    return trackerMappingStages.flatMap((stage) => {
      const held = rows.filter((row) => row.stage === stage);
      const [first] = held;
      return first === undefined
        ? []
        : [{ stage, source: first.source, values: held.map((r) => r.value) }];
    });
  }

  async setStage(props: {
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
      await (props.transaction ?? this.database.orm).transaction(
        async (transaction) => {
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
      );
    } catch (error) {
      if (stageValuePlacedSchema.safeParse(error).success) {
        throw new TrackerValueAlreadyMappedError({ cause: error });
      }
      throw error;
    }
  }

  async recordSeen(props: {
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
    await (props.transaction ?? this.database.orm).transaction(
      async (transaction) => {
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
    );
  }
}
