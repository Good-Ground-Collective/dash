import type { DependencyRecord } from '#src/objectives/contracts/objective-records.ts';

/**
 * One depth-first walk of the graph: when each ticket was reached and which are still on the walk's
 * stack.
 */
interface Walk {
  blockers: ReadonlyMap<string, readonly string[]>;
  reached: Map<string, number>;
  lowest: Map<string, number>;
  stack: string[];
  stacked: Set<string>;
  cycles: string[][];
}

/**
 * The cycles of a blocked-by graph, found with Tarjan's algorithm: its strongly connected
 * components of more than one ticket, and each ticket that blocks itself.
 */
export class TarjanDependencyGraphCycles {
  /**
   * Edges naming a ticket outside `nodeIds` are ignored. The ids of a cycle are sorted, and the
   * cycles are ordered by their first id.
   */
  static of(props: {
    nodeIds: readonly string[];
    edges: readonly DependencyRecord[];
  }): string[][] {
    const blockers = new Map<string, string[]>(
      props.nodeIds.map((nodeId) => [nodeId, []]),
    );
    for (const { ticketNodeId, blockedByNodeId } of props.edges) {
      if (blockers.has(blockedByNodeId)) {
        blockers.get(ticketNodeId)?.push(blockedByNodeId);
      }
    }

    const walk: Walk = {
      blockers,
      reached: new Map(),
      lowest: new Map(),
      stack: [],
      stacked: new Set(),
      cycles: [],
    };
    for (const nodeId of blockers.keys()) {
      if (!walk.reached.has(nodeId)) {
        TarjanDependencyGraphCycles.visit({ walk, nodeId });
      }
    }
    return walk.cycles.toSorted(([left = ''], [right = '']) =>
      left.localeCompare(right),
    );
  }

  private static visit(props: { walk: Walk; nodeId: string }): void {
    const { walk, nodeId } = props;
    const order = walk.reached.size;
    walk.reached.set(nodeId, order);
    walk.lowest.set(nodeId, order);
    walk.stack.push(nodeId);
    walk.stacked.add(nodeId);

    const blockers = walk.blockers.get(nodeId) ?? [];
    for (const blocker of blockers) {
      if (!walk.reached.has(blocker)) {
        TarjanDependencyGraphCycles.visit({ walk, nodeId: blocker });
        TarjanDependencyGraphCycles.lower({
          walk,
          nodeId,
          to: walk.lowest.get(blocker),
        });
      } else if (walk.stacked.has(blocker)) {
        TarjanDependencyGraphCycles.lower({
          walk,
          nodeId,
          to: walk.reached.get(blocker),
        });
      }
    }
    if (walk.lowest.get(nodeId) !== order) {
      return;
    }

    const component = walk.stack.splice(walk.stack.lastIndexOf(nodeId));
    for (const member of component) {
      walk.stacked.delete(member);
    }
    if (component.length > 1 || blockers.includes(nodeId)) {
      walk.cycles.push(component.toSorted());
    }
  }

  private static lower(props: {
    walk: Walk;
    nodeId: string;
    to: number | undefined;
  }): void {
    const { walk, nodeId, to } = props;
    const current = walk.lowest.get(nodeId);
    if (to !== undefined && current !== undefined && to < current) {
      walk.lowest.set(nodeId, to);
    }
  }
}
