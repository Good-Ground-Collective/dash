import { z } from 'zod';

import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';
import type { StatusStageRepository } from '#src/objectives/repositories/status-stages/status-stage-repository.ts';
import { StatusScopedRecords } from '#src/objectives/services/status-stage-overrides/status-scoped-records.ts';

const trackedStatusStageOverridesPropsSchema = z.object({
  statusStages:
    z.custom<Pick<StatusStageRepository, 'overridesOf' | 'recordSeen'>>(),
});

/** Puts the stages a connection’s owner chose over the stages the default rules gave a read. */
export interface StatusStageOverrides {
  /** Remembers the statuses the read found and returns it with every status the owner mapped moved to their stage. */
  apply(props: {
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords>;
}

export class TrackedStatusStageOverrides implements StatusStageOverrides {
  private readonly statusStages: Pick<
    StatusStageRepository,
    'overridesOf' | 'recordSeen'
  >;

  constructor(props: z.input<typeof trackedStatusStageOverridesPropsSchema>) {
    this.statusStages =
      trackedStatusStageOverridesPropsSchema.parse(props).statusStages;
  }

  async apply(props: {
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords> {
    const { connectionId, transaction } = props;
    const scoped = new StatusScopedRecords(props);
    await this.statusStages.recordSeen({
      connectionId,
      statuses: scoped.statuses(),
      transaction,
    });
    return scoped.withOverrides(
      await this.statusStages.overridesOf({ connectionId, transaction }),
    );
  }
}
