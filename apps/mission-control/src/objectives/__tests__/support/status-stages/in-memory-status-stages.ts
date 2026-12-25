import type { WorkItemStage } from '@dash/integrations-core';

import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type {
  SeenStatus,
  StatusStageList,
  StatusStageOverride,
  StatusStageTarget,
} from '#src/objectives/contracts/status-stages.ts';
import type { StatusStageRepository } from '#src/objectives/repositories/status-stages/status-stage-repository.ts';
import { StatusScopedRecords } from '#src/objectives/services/status-stage-overrides/status-scoped-records.ts';

interface HeldStatus extends SeenStatus {
  connectionId: string;
  overrideStage: WorkItemStage | null;
}

/** The statuses each connection has reported and the stages chosen for them, in memory, over the connections and stored objectives of `records`. */
export class InMemoryStatusStages implements StatusStageRepository {
  private readonly held: HeldStatus[] = [];
  private readonly records: InMemoryObjectiveRecords;

  constructor(props: { records: InMemoryObjectiveRecords }) {
    this.records = props.records;
  }

  async recordSeen(props: {
    connectionId: string;
    statuses: readonly SeenStatus[];
  }): Promise<void> {
    for (const status of props.statuses) {
      const known = this.find({ ...status, connectionId: props.connectionId });
      if (known === undefined) {
        this.held.push({
          ...status,
          connectionId: props.connectionId,
          overrideStage: null,
        });
      } else {
        known.defaultStage = status.defaultStage;
      }
    }
  }

  async overridesOf(props: {
    connectionId: string;
  }): Promise<StatusStageOverride[]> {
    return this.held.flatMap(
      ({ connectionId, scopeNodeId, statusName, overrideStage }) =>
        connectionId === props.connectionId && overrideStage !== null
          ? [{ scopeNodeId, statusName, stage: overrideStage }]
          : [],
    );
  }

  async listFor(props: { workspaceId: string }): Promise<StatusStageList[]> {
    const lists = new Map<string, StatusStageList>();
    for (const status of this.held) {
      const target = this.records.targets.find(
        ({ connectionId }) => connectionId === status.connectionId,
      );
      if (target?.workspaceId !== props.workspaceId) {
        continue;
      }
      const project = this.records.syncs
        .get(status.connectionId)
        ?.records.initiatives.find(
          ({ nodeId }) => nodeId === status.scopeNodeId,
        );
      const title =
        target.provider === 'jira' ? target.account.login : project?.title;
      if (title === undefined) {
        continue;
      }
      const key = `${status.connectionId}:${status.scopeNodeId}`;
      const list = lists.get(key) ?? {
        connectionId: status.connectionId,
        provider: target.provider,
        scopeNodeId: status.scopeNodeId,
        title,
        account: target.account.login,
        statuses: [],
      };
      list.statuses.push({
        statusName: status.statusName,
        defaultStage: status.defaultStage,
        overrideStage: status.overrideStage,
      });
      lists.set(key, list);
    }
    return [...lists.values()];
  }

  async setOverride(
    props: StatusStageTarget & {
      workspaceId: string;
      stage: WorkItemStage | null;
    },
  ): Promise<boolean> {
    const status = this.find(props);
    const target = this.records.targets.find(
      ({ connectionId }) => connectionId === props.connectionId,
    );
    if (status === undefined || target?.workspaceId !== props.workspaceId) {
      return false;
    }
    status.overrideStage = props.stage;

    const stored = this.records.syncs.get(props.connectionId);
    if (stored !== undefined) {
      stored.records = new StatusScopedRecords({
        provider: target.provider,
        records: stored.records,
      }).withOverrides(
        this.held
          .filter(({ connectionId }) => connectionId === props.connectionId)
          .map(({ scopeNodeId, statusName, defaultStage, overrideStage }) => ({
            scopeNodeId,
            statusName,
            stage: overrideStage ?? defaultStage,
          })),
      );
    }
    return true;
  }

  private find(props: {
    connectionId: string;
    scopeNodeId: string;
    statusName: string;
  }): HeldStatus | undefined {
    return this.held.find(
      (status) =>
        status.connectionId === props.connectionId &&
        status.scopeNodeId === props.scopeNodeId &&
        status.statusName === props.statusName,
    );
  }
}
