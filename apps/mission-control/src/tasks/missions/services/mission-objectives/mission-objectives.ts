import { z } from 'zod';

import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';

const storedMissionObjectivesPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
});

export interface MissionObjectives {
  /**
   * The workspace's initiative or epic with tracker node id `id`. Rejects with
   * `ObjectiveNotFoundError` when it has none.
   */
  find(props: { workspaceId: string; id: string }): Promise<MissionObjective>;
}

/** Read from the stored records, from the connection `ObjectiveHolding` takes it from. */
export class StoredMissionObjectives implements MissionObjectives {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;

  constructor(props: z.input<typeof storedMissionObjectivesPropsSchema>) {
    this.reader = storedMissionObjectivesPropsSchema.parse(props).reader;
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<MissionObjective> {
    const connections = await this.reader.recordsFor({
      workspaceId: props.workspaceId,
    });
    const found = ObjectiveHolding.of(connections, props.id);
    if (found === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }
    return found;
  }
}
