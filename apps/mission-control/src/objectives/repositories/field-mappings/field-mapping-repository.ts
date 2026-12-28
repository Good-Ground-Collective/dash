import { z } from 'zod';

import type {
  FieldChoice,
  PlacedPriorityValue,
  SeenPriorityValue,
} from '#src/objectives/contracts/field-mapping.ts';
import { JoinedTransaction } from '#src/objectives/repositories/joined-transactions/joined-transaction.ts';
import { FieldMappingScopeKeys } from '#src/objectives/repositories/field-mappings/field-mapping-scope-keys.ts';
import { FieldMappingSeenValues } from '#src/objectives/repositories/field-mappings/field-mapping-seen-values.ts';
import {
  DrizzleTrackerMappingRepository,
  type TrackerMappingRepository,
} from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/**
 * What a connection's reads take from the priority and due date mappings, which the workspace
 * holds and shares between every connection in it that covers a scope.
 */
export interface FieldMappingRepository {
  /**
   * Remembers the values a read met in each scope's priority field, counting the tickets that
   * carried each. A value met for the first time takes its default P row, and one already known
   * stays where it is. Inside `transaction` when one is given.
   */
  recordSeen(props: {
    workspaceId: string;
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The fields chosen for the connection's scopes. */
  choicesOf(props: {
    workspaceId: string;
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<FieldChoice[]>;
  /** The values placed in the P rows of the connection's scopes that chose a priority field. */
  prioritiesOf(props: {
    workspaceId: string;
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<PlacedPriorityValue[]>;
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
    workspaceId: string;
    connectionId: string;
    values: readonly SeenPriorityValue[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    if (props.values.length === 0) {
      return;
    }
    await JoinedTransaction.run({
      ...props,
      database: this.database,
      work: (transaction) =>
        FieldMappingSeenValues.record({
          ...props,
          transaction,
          mappings: this.mappings,
        }),
    });
  }

  async choicesOf(props: {
    workspaceId: string;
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
    workspaceId: string;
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

  private async coveringOf(props: {
    workspaceId: string;
    connectionId: string;
    transaction?: Transaction | undefined;
  }) {
    return JoinedTransaction.run({
      ...props,
      database: this.database,
      work: async (transaction) => {
        const connection = await FieldMappingScopeKeys.connectionOf({
          executor: transaction,
          connectionId: props.connectionId,
        });
        if (connection === null) {
          return [];
        }
        const mappings = await this.mappings.fieldMappings({
          workspaceId: connection.workspaceId,
          transaction,
        });
        return FieldMappingScopeKeys.covering({ connection, mappings });
      },
    });
  }
}
