import type { WorkItemStage } from '@dash/integrations-core';

import type {
  MappedRow,
  TrackerMappedRowRepository,
} from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';

/** A stored row in memory, with the workspace and scope it is found by. */
export type HeldMappedRow = MappedRow & {
  workspaceId: string;
  scopeKey: string;
};

export class InMemoryTrackerMappedRowRepository implements TrackerMappedRowRepository {
  readonly held: HeldMappedRow[] = [];
  readonly heldWorkspaces: string[] = [];

  async holdReads(props: { workspaceId: string }): Promise<void> {
    this.heldWorkspaces.push(props.workspaceId);
  }

  async inScope(props: {
    workspaceId: string;
    scopeKey: string;
  }): Promise<MappedRow[]> {
    return this.held
      .filter(
        (row) =>
          row.workspaceId === props.workspaceId &&
          row.scopeKey === props.scopeKey,
      )
      .map((row) => ({ ...row }));
  }

  async moveTo(props: {
    stage: WorkItemStage;
    rows: readonly MappedRow[];
  }): Promise<void> {
    for (const moved of props.rows) {
      for (const row of this.held) {
        if (
          row.level === moved.level &&
          row.connectionId === moved.connectionId &&
          row.nodeId === moved.nodeId
        ) {
          row.stage = props.stage;
        }
      }
    }
  }
}
