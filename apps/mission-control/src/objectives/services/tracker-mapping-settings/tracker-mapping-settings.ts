import type { Priority } from '@dash/integrations-core';
import { z } from 'zod';

import type { MappedField } from '#src/objectives/contracts/field-mapping.ts';
import type { TrackerStageBody } from '#src/objectives/contracts/tracker-mappings/tracker-mapping-settings.ts';
import type { TrackerMappingStage } from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  TrackerMappingNotFoundError,
  TrackerPriorityFieldNotChosenError,
  TrackerStageSourceInvalidError,
} from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import type { TrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import type { TrackerMappingChangeRepository } from '#src/objectives/repositories/tracker-mapping-changes/tracker-mapping-change-repository.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import type { FieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import type { MappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** Which mapping a change is for, and the workspace of whoever makes it. */
export interface TrackerMappingTarget {
  workspaceId: string;
  mappingId: string;
}

/**
 * Changes to the mapping a workspace holds for a GitHub organization or Jira space. Each one
 * restages the stored work of the scope with the change, then tells the workspace's browsers
 * once for each connection holding some of it. A mapping of another workspace throws
 * `TrackerMappingNotFoundError`, and a value another row holds `TrackerValueAlreadyMappedError`.
 */
export interface TrackerMappingSettings {
  /** Replaces one stage row's values, and on GitHub the source it reads them from. */
  setStage(
    props: TrackerMappingTarget &
      TrackerStageBody & { stage: TrackerMappingStage },
  ): Promise<void>;
  setPriorityField(
    props: TrackerMappingTarget & { field: MappedField | null },
  ): Promise<void>;
  /**
   * Replaces one P row's values. On Jira with no field chosen this chooses the system Priority,
   * which is what the space reads already. A GitHub organization needs a chosen field first.
   */
  setPriority(
    props: TrackerMappingTarget & {
      priority: Priority;
      values: readonly string[];
    },
  ): Promise<void>;
  /** Null turns due dates off for the scope. */
  setDueDateField(
    props: TrackerMappingTarget & { field: MappedField | null },
  ): Promise<void>;
}

const trackedTrackerMappingSettingsPropsSchema = z.object({
  mappings: z.custom<TrackerMappingRepository>(),
  changes: z.custom<TrackerMappingChangeRepository>(),
  rows: z.custom<Pick<TrackerMappedRowRepository, 'holdReads'>>(),
  applier: z.custom<Pick<MappingApplier, 'restage'>>(),
  announcer: z.custom<FieldMappingChangeAnnouncer>(),
});

interface Change {
  mapping: TrackerFieldMapping;
  transaction: Transaction;
}

export class TrackedTrackerMappingSettings implements TrackerMappingSettings {
  private readonly props: z.output<
    typeof trackedTrackerMappingSettingsPropsSchema
  >;

  constructor(props: z.input<typeof trackedTrackerMappingSettingsPropsSchema>) {
    this.props = trackedTrackerMappingSettingsPropsSchema.parse(props);
  }

  async setStage(
    props: TrackerMappingTarget &
      TrackerStageBody & { stage: TrackerMappingStage },
  ): Promise<void> {
    const { stage, values } = props;
    await this.change(props, async ({ mapping, transaction }) => {
      const isJira = mapping.provider === 'jira';
      const isMissing = !isJira && values.length > 0 && !props.source;
      if (isMissing || (isJira && props.source !== undefined)) {
        throw new TrackerStageSourceInvalidError({
          provider: mapping.provider,
        });
      }

      const row = {
        workspaceId: mapping.workspaceId,
        mappingId: mapping.id,
        stage,
        source: isJira ? 'status' : (props.source ?? 'label'),
        transaction,
      } as const;
      await this.props.mappings.setStage({ ...row, values: [] });
      await this.props.mappings.setStage({ ...row, values });
      return [];
    });
  }

  async setPriorityField(
    props: TrackerMappingTarget & { field: MappedField | null },
  ): Promise<void> {
    await this.change(props, async ({ mapping, transaction }) => {
      await this.props.mappings.setPriorityField({
        workspaceId: mapping.workspaceId,
        mappingId: mapping.id,
        field: props.field,
        transaction,
      });
      return [];
    });
  }

  async setPriority(
    props: TrackerMappingTarget & {
      priority: Priority;
      values: readonly string[];
    },
  ): Promise<void> {
    await this.change(props, async ({ mapping, transaction }) => {
      const target = {
        workspaceId: mapping.workspaceId,
        mappingId: mapping.id,
        transaction,
      };
      if (mapping.priorityField === null) {
        if (mapping.provider !== 'jira') {
          throw new TrackerPriorityFieldNotChosenError();
        }
        await this.props.mappings.setPriorityField({
          ...target,
          field: {
            id: FieldMappingScopes.JIRA_PRIORITY_FIELD_ID,
            name: 'Priority',
          },
        });
      }

      await this.props.mappings.setPriority({
        ...target,
        priority: props.priority,
        values: props.values,
      });
      return this.props.changes.restagePriorities(target);
    });
  }

  async setDueDateField(
    props: TrackerMappingTarget & { field: MappedField | null },
  ): Promise<void> {
    await this.change(props, async ({ mapping, transaction }) => {
      const turnedOff =
        mapping.provider === 'jira' ? FieldMappingScopes.NO_DUE_DATE : null;
      await this.props.mappings.setDueDateField({
        workspaceId: mapping.workspaceId,
        mappingId: mapping.id,
        field: props.field ?? turnedOff,
        transaction,
      });
      return [];
    });
  }

  /**
   * Holds off the workspace's reads before `write` touches the mapping, since a read in flight
   * writes to the same rows. `write` answers the connections it moved tickets of itself.
   */
  private async change(
    target: TrackerMappingTarget,
    write: (change: Change) => Promise<string[]>,
  ): Promise<void> {
    const { workspaceId, mappingId } = target;
    const affected = await this.props.changes.atomically(
      workspaceId,
      async (transaction) => {
        await this.props.rows.holdReads({ workspaceId, transaction });
        const held = await this.props.mappings.fieldMappings({
          workspaceId,
          transaction,
        });
        const mapping = held.find(({ id }) => id === mappingId);
        if (mapping === undefined) {
          throw new TrackerMappingNotFoundError({ mappingId });
        }

        const moved = await write({ mapping, transaction });
        const restaged = await this.props.applier.restage({
          workspaceId,
          scopeKey: mapping.scopeKey,
          transaction,
        });
        return new Set([...restaged, ...moved]);
      },
    );

    for (const connectionId of affected) {
      this.props.announcer.announce({ connectionId, workspaceId });
    }
  }
}
