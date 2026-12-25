import { z } from 'zod';

import type { ObjectiveSyncStarted } from '#src/objectives/contracts/objective-sync.ts';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import type { ObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';

export interface ObjectiveSyncNow {
  /**
   * Starts a read of the workspace's connection holding the initiative or epic, whoever made
   * it, without waiting for it. Rejects with `ObjectiveNotFoundError` when no connection of the
   * workspace holds it. A read that fails to start leaves the connection out of cooldown.
   */
  start(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveSyncStarted>;
}

const cooledObjectiveSyncNowPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
  cooldown: z.custom<ObjectiveSyncCooldown>(),
  workflows: z.custom<Pick<ObjectiveReconcileWorkflows, 'syncConnection'>>(),
});

export class CooledObjectiveSyncNow implements ObjectiveSyncNow {
  private readonly reader: Pick<ObjectiveRecordReader, 'placementsFor'>;
  private readonly cooldown: ObjectiveSyncCooldown;
  private readonly workflows: Pick<
    ObjectiveReconcileWorkflows,
    'syncConnection'
  >;

  constructor(props: z.input<typeof cooledObjectiveSyncNowPropsSchema>) {
    const parsed = cooledObjectiveSyncNowPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.cooldown = parsed.cooldown;
    this.workflows = parsed.workflows;
  }

  async start(props: {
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
    workspaceId: string;
    objectiveId: string;
  }): Promise<string> {
    const connections = await this.reader.placementsFor({
      workspaceId: props.workspaceId,
    });
    const held = ObjectiveHolding.recordOf(connections, props.objectiveId);
    if (held === null) {
      throw new ObjectiveNotFoundError({ id: props.objectiveId });
    }
    return held.connection.connectionId;
  }
}
