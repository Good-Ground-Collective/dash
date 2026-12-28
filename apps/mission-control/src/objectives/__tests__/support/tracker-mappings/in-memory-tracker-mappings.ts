import { randomUUID } from 'node:crypto';

import type { Priority } from '@dash/integrations-core';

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
import type { MappedField } from '#src/objectives/contracts/field-mapping.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import {
  TrackerStageSourceConflictError,
  TrackerValueAlreadyMappedError,
} from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';

interface HeldMapping extends TrackerMapping {
  scopeName: string | null;
  rows: Map<TrackerMappingStage, TrackerStageValues>;
  seen: Map<string, SeenTrackerValue>;
  priorityField: MappedField | null;
  dueDateField: MappedField | null;
  priorities: Map<string, Priority>;
}

export class InMemoryTrackerMappings implements TrackerMappingRepository {
  private held: HeldMapping[] = [];

  /** A way back to the mappings as they are now, as a rolled back transaction leaves them. */
  snapshot(): () => void {
    const copy = structuredClone(this.held);
    return () => {
      this.held = copy;
    };
  }

  async seenValues(props: { mappingId: string }): Promise<SeenTrackerValue[]> {
    return [...(this.find(props.mappingId)?.seen.values() ?? [])].toSorted(
      (left, right) =>
        left.value.localeCompare(right.value) ||
        left.kind.localeCompare(right.kind),
    );
  }

  async findOrCreate(props: {
    workspaceId: string;
    provider: TrackerMappingProvider;
    scopeKey: string;
  }): Promise<TrackerMapping> {
    const { workspaceId, provider, scopeKey } = props;
    let mapping = this.held.find(
      (held) => held.workspaceId === workspaceId && held.scopeKey === scopeKey,
    );
    if (mapping === undefined) {
      mapping = {
        id: randomUUID(),
        workspaceId,
        provider,
        scopeKey,
        scopeName: null,
        rows: new Map(),
        seen: new Map(),
        priorityField: null,
        dueDateField: null,
        priorities: new Map(),
      };
      this.held.push(mapping);
    }
    return {
      id: mapping.id,
      workspaceId,
      provider: mapping.provider,
      scopeKey,
    };
  }

  async recordScopeName(props: {
    mappingId: string;
    name: string;
  }): Promise<void> {
    const mapping = this.find(props.mappingId);
    if (mapping !== undefined) {
      mapping.scopeName = props.name;
    }
  }

  async list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]> {
    return this.held
      .filter(({ workspaceId }) => workspaceId === props.workspaceId)
      .map(({ id, provider, scopeKey, scopeName, rows, seen }) => ({
        id,
        provider,
        scopeKey,
        scopeName,
        unmappedCount: [...seen.values()].filter(
          ({ kind, value }) =>
            kind !== 'priority' &&
            ![...rows.values()].some(
              (row) => row.source === kind && row.values.includes(value),
            ),
        ).length,
      }))
      .toSorted((left, right) => left.scopeKey.localeCompare(right.scopeKey));
  }

  async stageValues(props: {
    mappingId: string;
  }): Promise<TrackerStageValues[]> {
    const rows = this.find(props.mappingId)?.rows;
    return trackerMappingStages.flatMap((stage) => {
      const row = rows?.get(stage);
      return row === undefined ? [] : [{ ...row, values: [...row.values] }];
    });
  }

  async setStage(props: {
    mappingId: string;
    stage: TrackerMappingStage;
    source: TrackerValueSource;
    values: readonly string[];
  }): Promise<void> {
    const { stage, source } = props;
    const values = [...new Set(props.values)].toSorted((left, right) =>
      left.localeCompare(right),
    );
    const rows = this.find(props.mappingId)?.rows;
    if (values.length === 0) {
      rows?.delete(stage);
      return;
    }

    const held = rows?.get(stage);
    if (held !== undefined && held.source !== source) {
      throw new TrackerStageSourceConflictError({ stage, source: held.source });
    }
    const placedElsewhere = [...(rows?.values() ?? [])].some(
      (row) =>
        row.stage !== stage &&
        row.source === source &&
        row.values.some((value) => values.includes(value)),
    );
    if (placedElsewhere) {
      throw new TrackerValueAlreadyMappedError();
    }
    rows?.set(stage, { stage, source, values });
  }

  async recordSeen(props: {
    mappingId: string;
    values: readonly SeenTrackerValue[];
  }): Promise<void> {
    const mapping = this.find(props.mappingId);
    for (const value of props.values) {
      const key = JSON.stringify([value.kind, value.value]);
      const priority = PriorityDefaults.of(value.value);
      if (
        value.kind === 'priority' &&
        priority !== null &&
        mapping?.seen.has(key) === false &&
        !mapping.priorities.has(value.value)
      ) {
        mapping.priorities.set(value.value, priority);
      }
      mapping?.seen.set(key, { ...value });
    }
  }

  async fieldMappings(props: {
    workspaceId: string;
  }): Promise<TrackerFieldMapping[]> {
    return this.held
      .filter(({ workspaceId }) => workspaceId === props.workspaceId)
      .map((held) => ({
        id: held.id,
        workspaceId: held.workspaceId,
        provider: held.provider,
        scopeKey: held.scopeKey,
        scopeName: held.scopeName,
        priorityField: held.priorityField,
        dueDateField: held.dueDateField,
        priorities: [...held.priorities]
          .map(([value, priority]) => ({ value, priority }))
          .toSorted((left, right) => left.value.localeCompare(right.value)),
        seenPriorities: [...held.seen.values()]
          .flatMap(({ kind, value }) => (kind === 'priority' ? [value] : []))
          .toSorted((left, right) => left.localeCompare(right)),
      }))
      .toSorted((left, right) => left.scopeKey.localeCompare(right.scopeKey));
  }

  async setPriorityField(props: {
    mappingId: string;
    field: MappedField | null;
  }): Promise<void> {
    const mapping = this.find(props.mappingId);
    if (mapping === undefined) {
      return;
    }
    const read = (chosen: MappedField | null) =>
      FieldMappingScopes.priorityFieldRead({
        provider: mapping.provider,
        chosen: chosen?.id ?? null,
      });
    const isReadElsewhere = read(mapping.priorityField) !== read(props.field);
    mapping.priorityField = props.field;
    if (!isReadElsewhere) {
      return;
    }
    mapping.priorities.clear();
    for (const [key, { kind }] of mapping.seen) {
      if (kind === 'priority') {
        mapping.seen.delete(key);
      }
    }
  }

  async setDueDateField(props: {
    mappingId: string;
    field: MappedField | null;
  }): Promise<void> {
    const mapping = this.find(props.mappingId);
    if (mapping !== undefined) {
      mapping.dueDateField = props.field;
    }
  }

  async setPriority(props: {
    mappingId: string;
    priority: Priority;
    values: readonly string[];
  }): Promise<void> {
    const priorities = this.find(props.mappingId)?.priorities;
    const placedElsewhere = props.values.some((value) => {
      const held = priorities?.get(value);
      return held !== undefined && held !== props.priority;
    });
    if (placedElsewhere) {
      throw new TrackerValueAlreadyMappedError();
    }
    for (const [value, held] of priorities ?? []) {
      if (held === props.priority) {
        priorities?.delete(value);
      }
    }
    for (const value of props.values) {
      priorities?.set(value, props.priority);
    }
  }

  private find(mappingId: string): HeldMapping | undefined {
    return this.held.find(({ id }) => id === mappingId);
  }
}
