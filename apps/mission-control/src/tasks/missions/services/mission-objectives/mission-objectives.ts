import { z } from 'zod';

import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type {
  ConnectionObjectives,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';

const storedMissionObjectivesPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
});

export interface MissionObjectives {
  /**
   * The person's initiative or epic with tracker node id `id`. Rejects with
   * `ObjectiveNotFoundError` when they have none.
   */
  find(props: { userId: string; id: string }): Promise<MissionObjective>;
}

/**
 * Read from the stored records. An initiative wins over an epic, and an objective several
 * connections hold is taken from the first by account.
 */
export class StoredMissionObjectives implements MissionObjectives {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;

  constructor(props: z.input<typeof storedMissionObjectivesPropsSchema>) {
    this.reader = storedMissionObjectivesPropsSchema.parse(props).reader;
  }

  async find(props: { userId: string; id: string }): Promise<MissionObjective> {
    const connections = await this.reader.recordsFor({
      connectedBy: props.userId,
    });
    const found =
      StoredMissionObjectives.initiative(connections, props.id) ??
      StoredMissionObjectives.epic(connections, props.id);
    if (found === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }
    return found;
  }

  private static initiative(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): MissionObjective | null {
    for (const { provider, records } of connections) {
      const initiative = records.initiatives.find(
        ({ nodeId }) => nodeId === id,
      );
      if (initiative !== undefined) {
        const epicIds = new Set(
          records.placements
            .filter(({ initiativeNodeId }) => initiativeNodeId === id)
            .map(({ epicNodeId }) => epicNodeId),
        );
        return {
          id,
          provider,
          level: 'initiative',
          url: initiative.url,
          tickets: records.tickets.filter(({ epicNodeId }) =>
            epicIds.has(epicNodeId),
          ),
          connectionTickets: records.tickets,
        };
      }
    }
    return null;
  }

  private static epic(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): MissionObjective | null {
    for (const { provider, records } of connections) {
      const epic = records.epics.find(({ nodeId }) => nodeId === id);
      if (epic !== undefined) {
        return {
          id,
          provider,
          level: 'epic',
          url: epic.url,
          tickets: records.tickets.filter(
            ({ epicNodeId }) => epicNodeId === id,
          ),
          connectionTickets: records.tickets,
        };
      }
    }
    return null;
  }
}
