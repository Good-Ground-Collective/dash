import type { SandboxMark } from '@dash/integrations-core';

import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';

/** An initiative, epic or ticket whose mark puts a mission on the host. */
export interface MarkedNode {
  url: string;
  title: string;
}

/** Where a mission runs, and the nodes that put it on the host. */
export interface ResolvedSandbox {
  sandbox: SandboxMark;
  markedNodes: MarkedNode[];
}

/**
 * Where a mission on an objective runs: wholly on the host when any node it works is marked
 * `host`, else in a container. The objective's own mark always counts. A mission works open
 * tickets, so the mark of a closed ticket does not count, and the mark of an initiative's epic
 * counts unless the epic is closed with no open ticket under it.
 */
export class MissionSandbox {
  static resolve(objective: MissionObjective): ResolvedSandbox {
    const { epics, tickets } = objective;
    const open = tickets.filter(({ state }) => state === 'open');
    const worked = new Set(open.map(({ epicNodeId }) => epicNodeId));

    const markedNodes = [
      objective,
      ...epics.filter(
        ({ nodeId, state }) => state === 'open' || worked.has(nodeId),
      ),
      ...open,
    ]
      .filter(({ sandbox }) => sandbox === 'host')
      .map(({ url, title }) => ({ url, title }));
    return {
      sandbox: markedNodes.length > 0 ? 'host' : 'container',
      markedNodes,
    };
  }
}
