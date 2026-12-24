import { z } from 'zod';

import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import type {
  ConnectionObjectives,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { TarjanDependencyGraphCycles } from '#src/objectives/services/objective-dependency-cycles/dependency-graph-cycles.ts';

export interface ObjectiveDependencyCycles {
  /**
   * The groups of open tickets of the initiative or epic `id` that block each other, each as
   * the tickets' node ids. A ticket that blocks itself is a group of one. Rejects with
   * `ObjectiveNotFoundError` when `id` is no initiative or epic of the person's.
   */
  find(props: { userId: string; id: string }): Promise<string[][]>;
}

const storedObjectiveDependencyCyclesPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  dependencies: z.custom<ObjectiveDependencyReader>(),
});

/**
 * Cycles among an objective's stored tickets. An initiative wins over an epic, and an objective
 * several connections hold is taken from the first by account. Only edges between the objective's
 * own open tickets count: a blocker that is closed or outside the objective takes no part, so a
 * cycle that leaves the objective (for an epic, one through another epic's ticket) is
 * deliberately not reported.
 */
export class StoredObjectiveDependencyCycles implements ObjectiveDependencyCycles {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly dependencies: ObjectiveDependencyReader;

  constructor(
    props: z.input<typeof storedObjectiveDependencyCyclesPropsSchema>,
  ) {
    const { reader, dependencies } =
      storedObjectiveDependencyCyclesPropsSchema.parse(props);
    this.reader = reader;
    this.dependencies = dependencies;
  }

  async find(props: { userId: string; id: string }): Promise<string[][]> {
    const connections = await this.reader.recordsFor({
      connectedBy: props.userId,
    });
    const { connectionId, records, epicIds } =
      StoredObjectiveDependencyCycles.objective({ connections, id: props.id });

    const nodeIds = records.tickets
      .filter(
        ({ epicNodeId, state }) => epicIds.has(epicNodeId) && state === 'open',
      )
      .map(({ nodeId }) => nodeId);
    const edges = await this.dependencies.edgesFor({ connectionId });
    return TarjanDependencyGraphCycles.of({ nodeIds, edges });
  }

  /** The connection that holds the objective, and the epics whose tickets are the objective's. */
  private static objective(props: {
    connections: readonly ConnectionObjectives[];
    id: string;
  }): ConnectionObjectives & { epicIds: ReadonlySet<string> } {
    const { connections, id } = props;
    const initiative = connections.find(({ records }) =>
      records.initiatives.some(({ nodeId }) => nodeId === id),
    );
    if (initiative !== undefined) {
      const placed = initiative.records.placements.filter(
        ({ initiativeNodeId }) => initiativeNodeId === id,
      );
      return {
        ...initiative,
        epicIds: new Set(placed.map(({ epicNodeId }) => epicNodeId)),
      };
    }

    const epic = connections.find(({ records }) =>
      records.epics.some(({ nodeId }) => nodeId === id),
    );
    if (epic === undefined) {
      throw new ObjectiveNotFoundError({ id });
    }
    return { ...epic, epicIds: new Set([id]) };
  }
}
