import { z } from 'zod';

import type { ObjectiveSyncStarted } from '#src/objectives/contracts/objective-sync.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveSyncStateReader } from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';
import type { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import type { ObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';

export interface ObjectiveSyncNow {
  /**
   * Starts a read of the person's own connection holding the initiative or epic, without
   * waiting for it. Rejects with `ObjectiveNotFoundError` when no connection of theirs in the
   * workspace holds it. A read that fails to start leaves the connection out of cooldown.
   */
  start(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveSyncStarted>;
}

const cooledObjectiveSyncNowPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
  syncStates: z.custom<Pick<ObjectiveSyncStateReader, 'stateOf'>>(),
  cooldown: z.custom<ObjectiveSyncCooldown>(),
  workflows: z.custom<Pick<ObjectiveReconcileWorkflows, 'syncConnection'>>(),
});

export class CooledObjectiveSyncNow implements ObjectiveSyncNow {
  private readonly reader: Pick<ObjectiveRecordReader, 'placementsFor'>;
  private readonly syncStates: Pick<ObjectiveSyncStateReader, 'stateOf'>;
  private readonly cooldown: ObjectiveSyncCooldown;
  private readonly workflows: Pick<
    ObjectiveReconcileWorkflows,
    'syncConnection'
  >;

  constructor(props: z.input<typeof cooledObjectiveSyncNowPropsSchema>) {
    const parsed = cooledObjectiveSyncNowPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.syncStates = parsed.syncStates;
    this.cooldown = parsed.cooldown;
    this.workflows = parsed.workflows;
  }

  async start(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveSyncStarted> {
    const connectionId = await this.connectionOf(props);
    const release = this.cooldown.attempt({ connectionId });

    const startedAt = new Date().toISOString();
    try {
      await this.workflows.syncConnection({ connectionId });
    } catch (thrown) {
      release();
      throw thrown;
    }
    return { connectionId, startedAt };
  }

  private async connectionOf(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<string> {
    const connections = await this.reader.placementsFor({
      workspaceId: props.workspaceId,
    });
    for (const { connectionId, records } of connections) {
      const holds = [...records.initiatives, ...records.epics].some(
        ({ nodeId }) => nodeId === props.objectiveId,
      );
      if (holds && (await this.ownerOf(connectionId)) === props.userId) {
        return connectionId;
      }
    }
    throw new ObjectiveNotFoundError({ id: props.objectiveId });
  }

  private async ownerOf(connectionId: string): Promise<string | null> {
    const state = await this.syncStates.stateOf({ connectionId });
    return state?.ownerUserId ?? null;
  }
}
