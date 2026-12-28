import { z } from 'zod';

import type { HeldObjective } from '#src/objectives/contracts/held-objective.ts';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { TarjanDependencyGraphCycles } from '#src/objectives/services/objective-dependency-cycles/dependency-graph-cycles.ts';

export interface ObjectiveDependencyCycles {
  /**
   * The groups of open tickets that block each other and hold at least one ticket of the
   * initiative or epic `id`, each as the tickets' node ids. A ticket that blocks itself is a
   * group of one. A group may run through tickets outside the objective, such as another
   * epic's, since the objective's ticket is stuck all the same. Rejects with
   * `ObjectiveNotFoundError` when `id` is no initiative or epic of the workspace's.
   */
  find(props: { workspaceId: string; id: string }): Promise<string[][]>;

  /** The same groups for an objective already read, without reading the records again. */
  findIn(props: {
    workspaceId: string;
    objective: HeldObjective;
  }): Promise<string[][]>;
}

const storedObjectiveDependencyCyclesPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  dependencies: z.custom<ObjectiveDependencyReader>(),
});

/**
 * Cycles through an objective's stored tickets, found among all of its connection's open tickets.
 * The connection is the one `ObjectiveHolding` takes the objective from.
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

  async find(props: { workspaceId: string; id: string }): Promise<string[][]> {
    const connections = await this.reader.recordsFor({
      workspaceId: props.workspaceId,
    });
    const objective = ObjectiveHolding.of(connections, props.id);
    if (objective === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }
    return this.findIn({ workspaceId: props.workspaceId, objective });
  }

  async findIn(props: {
    workspaceId: string;
    objective: HeldObjective;
  }): Promise<string[][]> {
    const { objective } = props;
    const open = (tickets: HeldObjective['tickets']) =>
      tickets
        .filter(({ state }) => state === 'open')
        .map(({ nodeId }) => nodeId);
    const own = new Set(open(objective.tickets));
    const edges = await this.dependencies.edgesFor({
      workspaceId: props.workspaceId,
      connectionId: objective.connectionId,
    });

    return TarjanDependencyGraphCycles.of({
      nodeIds: open(objective.connectionTickets),
      edges,
    }).filter((cycle) => cycle.some((nodeId) => own.has(nodeId)));
  }
}
