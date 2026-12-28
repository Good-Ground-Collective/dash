import { z } from 'zod';

import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import type { MappedItem } from '#src/objectives/contracts/tracker-mappings/mapped-item.ts';
import {
  type TrackerScope,
  TrackerScopes,
} from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import type { TrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import {
  MappedStageResolver,
  type StageResolver,
} from '#src/objectives/services/tracker-mapping-applier/mapped-stage-resolver.ts';
import { SeenTrackerValues } from '#src/objectives/services/tracker-mapping-applier/seen-tracker-values.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

type ScopedItem = MappedItem & { scopeKey: string | null };

interface ScopeMapping {
  mappingId: string;
  resolver: StageResolver;
}

/** Gives stored work the stage its GitHub organization's or Jira space's mapping says. */
export interface MappingApplier {
  /**
   * Returns a read's `records` with each stage mapped, and remembers the values the read met.
   * A record with no scope key keeps its stage. `scopeNames` is what the tracker calls each
   * scope, by scope key, and is kept on the scope's mapping.
   */
  apply(props: {
    workspaceId: string;
    records: ObjectiveRecords;
    scopeNames?: Readonly<Record<string, string>> | undefined;
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords>;
  /**
   * Moves every stored row of the scope, on any of the workspace's connections, to the stage
   * the mapping now says. Call it in the transaction that changes the mapping. Answers the
   * connections that hold a row of the scope.
   */
  restage(props: {
    workspaceId: string;
    scopeKey: string;
    transaction: Transaction;
  }): Promise<string[]>;
}

const trackedMappingApplierPropsSchema = z.object({
  mappings:
    z.custom<
      Pick<
        TrackerMappingRepository,
        'findOrCreate' | 'stageValues' | 'recordSeen' | 'recordScopeName'
      >
    >(),
  rows: z.custom<TrackerMappedRowRepository>(),
});

export class TrackedMappingApplier implements MappingApplier {
  private readonly mappings: z.output<
    typeof trackedMappingApplierPropsSchema
  >['mappings'];
  private readonly rows: TrackerMappedRowRepository;

  constructor(props: z.input<typeof trackedMappingApplierPropsSchema>) {
    const parsed = trackedMappingApplierPropsSchema.parse(props);
    this.mappings = parsed.mappings;
    this.rows = parsed.rows;
  }

  async apply(props: {
    workspaceId: string;
    records: ObjectiveRecords;
    scopeNames?: Readonly<Record<string, string>> | undefined;
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords> {
    const { records } = props;
    const stageOf = await this.readStages(props);
    const staged = <T extends ScopedItem>(record: T): T => ({
      ...record,
      stage: stageOf(record),
    });
    return {
      ...records,
      initiatives: records.initiatives.map(staged),
      epics: records.epics.map(staged),
      tickets: records.tickets.map(staged),
    };
  }

  async restage(props: {
    workspaceId: string;
    scopeKey: string;
    transaction: Transaction;
  }): Promise<string[]> {
    const { workspaceId, transaction } = props;
    const scope = TrackerScopes.parse(props.scopeKey);
    if (scope === null) {
      return [];
    }
    await this.rows.holdReads({ workspaceId, transaction });

    const { resolver } = await this.mappingOf({
      workspaceId,
      scope,
      transaction,
    });
    const rows = await this.rows.inScope({
      workspaceId,
      scopeKey: scope.key,
      transaction,
    });

    const moved = rows.flatMap((row) => {
      const stage = resolver.stageOf(row);
      return stage === row.stage ? [] : [{ row, stage }];
    });
    for (const [stage, moves] of Map.groupBy(moved, ({ stage }) => stage)) {
      await this.rows.moveTo({
        stage,
        rows: moves.map(({ row }) => row),
        transaction,
      });
    }
    return [...new Set(rows.map(({ connectionId }) => connectionId))];
  }

  /**
   * Records what the read met in each of its scopes and answers the stage of each record. Scopes
   * are taken in key order, so two reads storing at once never wait on each other in a circle.
   */
  private async readStages(props: {
    workspaceId: string;
    records: ObjectiveRecords;
    scopeNames?: Readonly<Record<string, string>> | undefined;
    transaction?: Transaction | undefined;
  }): Promise<(record: ScopedItem) => ScopedItem['stage']> {
    const { workspaceId, records, transaction } = props;
    const items = [
      ...records.initiatives,
      ...records.epics,
      ...records.tickets,
    ];
    const tickets = new Set<MappedItem>(records.tickets);
    const scoped = Map.groupBy(items, ({ scopeKey }) => scopeKey ?? '');

    const resolvers = new Map<string, StageResolver>();
    for (const scopeKey of [...scoped.keys()].toSorted()) {
      const scope = TrackerScopes.parse(scopeKey);
      if (scope === null) {
        continue;
      }
      const { mappingId, resolver } = await this.mappingOf({
        workspaceId,
        scope,
        transaction,
      });
      const name = props.scopeNames?.[scopeKey];
      if (name !== undefined) {
        await this.mappings.recordScopeName({
          workspaceId,
          mappingId,
          name,
          transaction,
        });
      }
      await this.mappings.recordSeen({
        workspaceId,
        mappingId,
        values: SeenTrackerValues.of({
          provider: scope.provider,
          items: scoped.get(scopeKey) ?? [],
          tickets,
        }),
        transaction,
      });
      resolvers.set(scopeKey, resolver);
    }

    return (record) =>
      resolvers.get(record.scopeKey ?? '')?.stageOf(record) ?? record.stage;
  }

  private async mappingOf(props: {
    workspaceId: string;
    scope: TrackerScope;
    transaction?: Transaction | undefined;
  }): Promise<ScopeMapping> {
    const { workspaceId, scope, transaction } = props;
    const { id: mappingId } = await this.mappings.findOrCreate({
      workspaceId,
      provider: scope.provider,
      scopeKey: scope.key,
      transaction,
    });
    const rows = await this.mappings.stageValues({
      workspaceId,
      mappingId,
      transaction,
    });
    return {
      mappingId,
      resolver: new MappedStageResolver({ provider: scope.provider, rows }),
    };
  }
}
