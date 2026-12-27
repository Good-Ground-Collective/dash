import type { Priority } from '@dash/integrations-core';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import type { MappedField } from '#src/objectives/contracts/field-mapping.ts';
import type { TrackerMapping } from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import { TrackerValueAlreadyMappedError } from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import {
  trackerMappingPriorityValueTable,
  trackerMappingSeenValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** A mapping's priority and due date fields, its P rows and the priority values reads have met. */
export interface TrackerFieldMapping extends TrackerMapping {
  priorityField: MappedField | null;
  dueDateField: MappedField | null;
  priorities: { value: string; priority: Priority }[];
  seenPriorities: string[];
}

export interface TrackerFieldRepository {
  /** The priority and due date side of each of the workspace’s mappings. */
  fieldMappings(props: {
    workspaceId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerFieldMapping[]>;
  /**
   * Chooses the priority field, or none. The rows and seen values belong to the field the scope
   * reads, so both are emptied when that changes.
   */
  setPriorityField(props: {
    mappingId: string;
    field: MappedField | null;
    transaction?: Transaction | undefined;
  }): Promise<void>;
  setDueDateField(props: {
    mappingId: string;
    field: MappedField | null;
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /**
   * Replaces the values of one P row. A value another row holds throws
   * `TrackerValueAlreadyMappedError`, leaving the row as it was.
   */
  setPriority(props: {
    mappingId: string;
    priority: Priority;
    values: readonly string[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** Takes one value out of the row that holds it and places it in `priority`’s, if any. */
  moveValue(props: {
    mappingId: string;
    value: string;
    priority: Priority | null;
    transaction?: Transaction | undefined;
  }): Promise<void>;
}

/**
 * Postgres's unique_violation on a placed value, as node-postgres reports it under Drizzle's query
 * error.
 */
const priorityPlacedSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('tracker_mapping_priority_value_idx'),
  }),
});

const drizzleTrackerFieldRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleTrackerFieldRepository implements TrackerFieldRepository {
  protected readonly database: Database;

  constructor(props: z.input<typeof drizzleTrackerFieldRepositoryPropsSchema>) {
    this.database =
      drizzleTrackerFieldRepositoryPropsSchema.parse(props).database;
  }

  async fieldMappings(props: {
    workspaceId: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerFieldMapping[]> {
    const executor = props.transaction ?? this.database.orm;
    const mappings = await executor
      .select()
      .from(trackerMappingTable)
      .where(eq(trackerMappingTable.workspaceId, props.workspaceId))
      .orderBy(asc(trackerMappingTable.scopeKey));
    const ids = mappings.map(({ id }) => id);
    const placed = await executor
      .select()
      .from(trackerMappingPriorityValueTable)
      .where(inArray(trackerMappingPriorityValueTable.mappingId, ids))
      .orderBy(asc(trackerMappingPriorityValueTable.value));
    const seen = await executor
      .select()
      .from(trackerMappingSeenValueTable)
      .where(
        and(
          inArray(trackerMappingSeenValueTable.mappingId, ids),
          eq(trackerMappingSeenValueTable.kind, 'priority'),
        ),
      )
      .orderBy(asc(trackerMappingSeenValueTable.value));
    const field = (id: string | null, name: string | null) =>
      id === null ? null : { id, name: name ?? id };

    return mappings.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      provider: row.provider,
      scopeKey: row.scopeKey,
      priorityField: field(row.priorityField, row.priorityFieldName),
      dueDateField: field(row.dueDateField, row.dueDateFieldName),
      priorities: placed
        .filter(({ mappingId }) => mappingId === row.id)
        .map(({ value, priority }) => ({ value, priority })),
      seenPriorities: seen
        .filter(({ mappingId }) => mappingId === row.id)
        .map(({ value }) => value),
    }));
  }

  async setPriorityField(props: {
    mappingId: string;
    field: MappedField | null;
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { mappingId, field } = props;
    const isMapping = eq(trackerMappingTable.id, mappingId);
    await (props.transaction ?? this.database.orm).transaction(
      async (transaction) => {
        const [held] = await transaction
          .select()
          .from(trackerMappingTable)
          .where(isMapping)
          .for('update');
        if (held === undefined) {
          return;
        }
        await transaction
          .update(trackerMappingTable)
          .set({
            priorityField: field?.id ?? null,
            priorityFieldName: field?.name ?? null,
          })
          .where(isMapping);

        const read = (chosen: string | null) =>
          FieldMappingScopes.priorityFieldRead({
            provider: held.provider,
            chosen,
          });
        if (read(held.priorityField) === read(field?.id ?? null)) {
          return;
        }
        await transaction
          .delete(trackerMappingPriorityValueTable)
          .where(eq(trackerMappingPriorityValueTable.mappingId, mappingId));
        await transaction
          .delete(trackerMappingSeenValueTable)
          .where(
            and(
              eq(trackerMappingSeenValueTable.mappingId, mappingId),
              eq(trackerMappingSeenValueTable.kind, 'priority'),
            ),
          );
      },
    );
  }

  async setDueDateField(props: {
    mappingId: string;
    field: MappedField | null;
    transaction?: Transaction | undefined;
  }): Promise<void> {
    await (props.transaction ?? this.database.orm)
      .update(trackerMappingTable)
      .set({
        dueDateField: props.field?.id ?? null,
        dueDateFieldName: props.field?.name ?? null,
      })
      .where(eq(trackerMappingTable.id, props.mappingId));
  }

  async setPriority(props: {
    mappingId: string;
    priority: Priority;
    values: readonly string[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { mappingId, priority } = props;
    const values = [...new Set(props.values)];

    try {
      await (props.transaction ?? this.database.orm).transaction(
        async (transaction) => {
          await transaction
            .update(trackerMappingTable)
            .set({ updatedAt: new Date() })
            .where(eq(trackerMappingTable.id, mappingId));
          await transaction
            .delete(trackerMappingPriorityValueTable)
            .where(
              and(
                eq(trackerMappingPriorityValueTable.mappingId, mappingId),
                eq(trackerMappingPriorityValueTable.priority, priority),
              ),
            );
          if (values.length > 0) {
            await transaction
              .insert(trackerMappingPriorityValueTable)
              .values(values.map((value) => ({ mappingId, priority, value })));
          }
        },
      );
    } catch (error) {
      if (priorityPlacedSchema.safeParse(error).success) {
        throw new TrackerValueAlreadyMappedError({ cause: error });
      }
      throw error;
    }
  }

  async moveValue(props: {
    mappingId: string;
    value: string;
    priority: Priority | null;
    transaction?: Transaction | undefined;
  }): Promise<void> {
    const { mappingId, value, priority } = props;
    await (props.transaction ?? this.database.orm).transaction(
      async (transaction) => {
        await transaction
          .delete(trackerMappingPriorityValueTable)
          .where(
            and(
              eq(trackerMappingPriorityValueTable.mappingId, mappingId),
              eq(trackerMappingPriorityValueTable.value, value),
            ),
          );
        if (priority !== null) {
          await transaction
            .insert(trackerMappingPriorityValueTable)
            .values({ mappingId, priority, value });
        }
      },
    );
  }

  /**
   * Places each priority value the mapping has never seen in the row the default rule gives it,
   * unless a row already holds it. A value met before stays where it is, in a row or in none.
   */
  protected async placeUnseen(props: {
    values: readonly (typeof trackerMappingSeenValueTable.$inferInsert)[];
    transaction: Transaction;
  }): Promise<void> {
    const priorities = props.values.filter(({ kind }) => kind === 'priority');
    if (priorities.length === 0) {
      return;
    }
    const unseen = await props.transaction
      .insert(trackerMappingSeenValueTable)
      .values(priorities)
      .onConflictDoNothing()
      .returning({
        mappingId: trackerMappingSeenValueTable.mappingId,
        value: trackerMappingSeenValueTable.value,
      });
    const placed = unseen.flatMap(({ mappingId, value }) => {
      const priority = PriorityDefaults.of(value);
      return priority === null ? [] : [{ mappingId, priority, value }];
    });
    if (placed.length > 0) {
      await props.transaction
        .insert(trackerMappingPriorityValueTable)
        .values(placed)
        .onConflictDoNothing();
    }
  }
}
