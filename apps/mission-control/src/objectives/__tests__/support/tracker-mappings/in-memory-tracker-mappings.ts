import { randomUUID } from 'node:crypto';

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
} from '#src/objectives/errors.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';

interface HeldMapping extends TrackerMapping {
  rows: Map<TrackerMappingStage, TrackerStageValues>;
  seen: Map<string, SeenTrackerValue>;
}

/** Each workspace’s tracker mappings, in memory. */
export class InMemoryTrackerMappings implements TrackerMappingRepository {
  private readonly held: HeldMapping[] = [];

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
        rows: new Map(),
        seen: new Map(),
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

  async list(props: { workspaceId: string }): Promise<TrackerMappingSummary[]> {
    return this.held
      .filter(({ workspaceId }) => workspaceId === props.workspaceId)
      .map(({ id, provider, scopeKey, rows, seen }) => ({
        id,
        provider,
        scopeKey,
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
    const seen = this.find(props.mappingId)?.seen;
    for (const value of props.values) {
      seen?.set(JSON.stringify([value.kind, value.value]), { ...value });
    }
  }

  private find(mappingId: string): HeldMapping | undefined {
    return this.held.find(({ id }) => id === mappingId);
  }
}
