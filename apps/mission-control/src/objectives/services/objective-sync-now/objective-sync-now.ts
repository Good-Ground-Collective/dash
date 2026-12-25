import { z } from 'zod';

import type { ObjectiveSyncStarted } from '#src/objectives/contracts/objective-sync.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import type { ObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';

export interface ObjectiveSyncNow {
  /**
   * Starts a read of the connection holding the initiative or epic, without waiting for it.
   * Rejects with `ObjectiveNotFoundError` when it is none of the person's. A read that fails to
   * start leaves the connection out of cooldown.
   */
  start(props: {
    userId: string;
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
    userId: string;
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
    objectiveId: string;
  }): Promise<string> {
    const connections = await this.reader.placementsFor({
      connectedBy: props.userId,
    });
    const holding = connections.find(({ records }) =>
      [...records.initiatives, ...records.epics].some(
        ({ nodeId }) => nodeId === props.objectiveId,
      ),
    );
    if (holding === undefined) {
      throw new ObjectiveNotFoundError({ id: props.objectiveId });
    }
    return holding.connectionId;
  }
}
