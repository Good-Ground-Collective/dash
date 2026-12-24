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
   * The groups of open tickets that block each other and hold at least one ticket of the
   * initiative or epic `id`, each as the tickets' node ids. A ticket that blocks itself is a
   * group of one. A group may run through tickets outside the objective, such as another
   * epic's, since the objective's ticket is stuck all the same. Rejects with
   * `ObjectiveNotFoundError` when `id` is no initiative or epic of the person's.
   */
  find(props: { userId: string; id: string }): Promise<string[][]>;
}

const storedObjectiveDependencyCyclesPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  dependencies: z.custom<ObjectiveDependencyReader>(),
});

/**
 * Cycles through an objective's stored tickets, found among all of its connection's open tickets.
 * An initiative wins over an epic, and an objective several connections hold is taken from the
 * first by account.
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

    const open = records.tickets.filter(({ state }) => state === 'open');
    const own = new Set(
      open
        .filter(({ epicNodeId }) => epicIds.has(epicNodeId))
        .map(({ nodeId }) => nodeId),
    );
    const edges = await this.dependencies.edgesFor({ connectionId });
    return TarjanDependencyGraphCycles.of({
      nodeIds: open.map(({ nodeId }) => nodeId),
      edges,
    }).filter((cycle) => cycle.some((nodeId) => own.has(nodeId)));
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
