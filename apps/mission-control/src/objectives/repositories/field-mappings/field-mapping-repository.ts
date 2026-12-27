import type { FieldMappingOwner } from '#src/objectives/contracts/field-mapping.ts';
import type { Priority } from '@dash/integrations-core';
import { z } from 'zod';

import type {
  FieldChoice,
  FieldMapping,
  FieldMappingChange,
  FieldMappingTarget,
  MappedField,
  PlacedPriorityValue,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import { FieldMappingScopeKeys } from '#src/objectives/repositories/field-mappings/field-mapping-scope-keys.ts';
import { FieldMappingScopeLock } from '#src/objectives/repositories/field-mappings/field-mapping-scope-lock.ts';
import { FieldMappingSeenValues } from '#src/objectives/repositories/field-mappings/field-mapping-seen-values.ts';
import { FieldMappingValues } from '#src/objectives/repositories/field-mappings/field-mapping-values.ts';
import { FieldMappingScopeRows } from '#src/objectives/repositories/field-mappings/field-mapping-scope-rows.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import {
  DrizzleTrackerMappingRepository,
  type TrackerMappingRepository,
} from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { TrackerPriorityRestaging } from '#src/objectives/repositories/tracker-mappings/tracker-priority-restaging.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/**
 * The priority and due date mapping of each scope a person can map, held by the workspace and
 * shared by every connection in it that covers the scope. Every write answers the workspace of
 * the connection it was made through, or `null`, changing nothing, when the scope or value it
 * names is not one of that person's in that workspace.
 */
export interface FieldMappingRepository {
  /**
   * Remembers the values a read met in each scope's priority field, counting the tickets that
   * carried each. A value met for the first time takes its default P row, and one already known
   * stays where it is. Inside `transaction` when one is given.
   */
  recordSeen(props: {
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The fields chosen for the connection's scopes. */
  choicesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<FieldChoice[]>;
  /** The values placed in the P rows of the connection's scopes that chose a priority field. */
  prioritiesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<PlacedPriorityValue[]>;
  /** The mapping of every GitHub organization and Jira space of the person's in the workspace. */
  listFor(props: FieldMappingOwner): Promise<FieldMapping[]>;
  setChoice(
    props: Extract<FieldMappingChange, { setting: 'field' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
  /** Also re-stages the stored tickets read with the value. So does `reset` of a value. */
  setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
  /** Clears a field choice, or the priority chosen for a value. */
  reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null>;
}

const drizzleFieldMappingRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleFieldMappingRepository implements FieldMappingRepository {
  private readonly database: Database;
  private readonly mappings: TrackerMappingRepository;

  constructor(props: z.input<typeof drizzleFieldMappingRepositoryPropsSchema>) {
    this.database =
      drizzleFieldMappingRepositoryPropsSchema.parse(props).database;
    this.mappings = new DrizzleTrackerMappingRepository({
      database: this.database,
    });
  }

  async recordSeen(props: {
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    if (props.values.length === 0) {
      return;
    }
    await FieldMappingSeenValues.record({
      ...props,
      executor: props.transaction ?? this.database.orm,
      mappings: this.mappings,
    });
  }

  async choicesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<FieldChoice[]> {
    const mappings = await this.coveringOf(props);
    return mappings.flatMap(({ scopeNodeId, priorityField, dueDateField }) => {
      const priority: FieldChoice[] =
        priorityField === null
          ? []
          : [{ scopeNodeId, kind: 'priority', field: priorityField }];
      const dueDate: FieldChoice[] =
        dueDateField === null
          ? []
          : [{ scopeNodeId, kind: 'due_date', field: dueDateField }];
      return [...priority, ...dueDate];
    });
  }

  async prioritiesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<PlacedPriorityValue[]> {
    const mappings = await this.coveringOf(props);
    return mappings.flatMap(({ scopeNodeId, priorityField, priorities }) =>
      priorityField === null
        ? []
        : priorities.map(({ value, priority }) => ({
            scopeNodeId,
            fieldId: priorityField.id,
            rawValue: value,
            priority,
          })),
    );
  }

  async listFor(props: FieldMappingOwner): Promise<FieldMapping[]> {
    const scopes = await FieldMappingScopeRows.of({
      executor: this.database.orm,
      userId: props.userId,
      workspaceId: props.workspaceId,
    });
    const mappings = await this.mappings.fieldMappings(props);

    const listed: FieldMapping[] = [];
    for (const scope of scopes) {
      const connection = await FieldMappingScopeKeys.connectionOf({
        executor: this.database.orm,
        connectionId: scope.connectionId,
      });
      const key =
        connection === null
          ? null
          : FieldMappingScopeKeys.keyOf({ ...scope, connection });
      const mapping = mappings.find(({ scopeKey }) => scopeKey === key);
      listed.push({
        ...scope,
        priorityField: mapping?.priorityField ?? null,
        dueDateField: mapping?.dueDateField ?? null,
        values: FieldMappingValues.of(mapping),
      });
    }
    return listed;
  }

  async setChoice(
    props: Extract<FieldMappingChange, { setting: 'field' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    return FieldMappingScopeLock.run(
      { database: this.database, target: props },
      async (transaction, scope) => {
        const { id } = await this.mappings.findOrCreate({
          ...scope,
          transaction,
        });
        await this.setField({
          mappingId: id,
          kind: props.kind,
          field: props.field,
          transaction,
        });
        return true;
      },
    );
  }

  async setValue(
    props: Extract<FieldMappingChange, { setting: 'value' }> &
      FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    const priority = props.priority === 'none' ? null : props.priority;
    return FieldMappingScopeLock.run(
      { database: this.database, target: props },
      async (transaction, scope) =>
        this.place({ ...props, ...scope, priority, transaction }),
    );
  }

  async reset(
    props: FieldMappingTarget & FieldMappingOwner,
  ): Promise<{ workspaceId: string } | null> {
    return FieldMappingScopeLock.run(
      { database: this.database, target: props },
      async (transaction, scope) => {
        if (props.setting === 'value') {
          const priority = PriorityDefaults.of(props.rawValue);
          return this.place({ ...props, ...scope, priority, transaction });
        }
        const mapping = await this.mappingOf({ ...scope, transaction });
        if (mapping !== undefined) {
          await this.setField({
            mappingId: mapping.id,
            kind: props.kind,
            field: null,
            transaction,
          });
        }
        return true;
      },
    );
  }

  private async coveringOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }) {
    const connection = await FieldMappingScopeKeys.connectionOf({
      executor: props.transaction ?? this.database.orm,
      connectionId: props.connectionId,
    });
    if (connection === null) {
      return [];
    }
    const mappings = await this.mappings.fieldMappings({
      workspaceId: connection.workspaceId,
      transaction: props.transaction,
    });
    return FieldMappingScopeKeys.covering({ connection, mappings });
  }

  private async mappingOf(props: {
    workspaceId: string;
    scopeKey: string;
    transaction?: Transaction | undefined;
  }): Promise<TrackerFieldMapping | undefined> {
    const mappings = await this.mappings.fieldMappings(props);
    return mappings.find(({ scopeKey }) => scopeKey === props.scopeKey);
  }

  private async setField(props: {
    mappingId: string;
    kind: 'priority' | 'due_date';
    field: MappedField | null;
    transaction: Transaction;
  }): Promise<void> {
    await (props.kind === 'priority'
      ? this.mappings.setPriorityField(props)
      : this.mappings.setDueDateField(props));
  }

  /** False, changing nothing, for a value never met or of a field not chosen for priority. */
  private async place(props: {
    workspaceId: string;
    scopeKey: string;
    fieldId: string;
    rawValue: string;
    priority: Priority | null;
    transaction: Transaction;
  }): Promise<boolean> {
    const { rawValue, priority, transaction } = props;
    const mapping = await this.mappingOf(props);
    const isKnown =
      mapping?.priorityField?.id === props.fieldId &&
      FieldMappingValues.of(mapping).some(
        (value) => value.rawValue === rawValue,
      );
    if (!isKnown) {
      return false;
    }

    await this.mappings.moveValue({
      mappingId: mapping.id,
      value: rawValue,
      priority,
      transaction,
    });
    await TrackerPriorityRestaging.restage({
      transaction,
      mappingId: mapping.id,
    });
    return true;
  }
}
