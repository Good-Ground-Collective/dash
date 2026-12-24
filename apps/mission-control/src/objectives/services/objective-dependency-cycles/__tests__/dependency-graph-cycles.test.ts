import { describe, expect, it } from 'vitest';

import { TarjanDependencyGraphCycles } from '#src/objectives/services/objective-dependency-cycles/dependency-graph-cycles.ts';

class Edges {
  static blocked(ticketNodeId: string, blockedByNodeId: string) {
    return { ticketNodeId, blockedByNodeId };
  }
}

describe('TarjanDependencyGraphCycles', () => {
  it('finds no cycle where blockers only fan out and rejoin', () => {
    expect(
      TarjanDependencyGraphCycles.of({
        nodeIds: ['A', 'B', 'C', 'D'],
        edges: [
          Edges.blocked('A', 'B'),
          Edges.blocked('A', 'C'),
          Edges.blocked('B', 'D'),
          Edges.blocked('C', 'D'),
        ],
      }),
    ).toEqual([]);
  });

  it('finds each cycle once, sorted, and leaves out what only leads into one', () => {
    expect(
      TarjanDependencyGraphCycles.of({
        nodeIds: ['F', 'E', 'D', 'C', 'B', 'A'],
        edges: [
          Edges.blocked('F', 'D'),
          Edges.blocked('D', 'E'),
          Edges.blocked('E', 'F'),
          Edges.blocked('A', 'B'),
          Edges.blocked('B', 'A'),
          Edges.blocked('C', 'A'),
          Edges.blocked('D', 'A'),
        ],
      }),
    ).toEqual([
      ['A', 'B'],
      ['D', 'E', 'F'],
    ]);
  });

  it('counts a ticket that blocks itself as a cycle of one', () => {
    expect(
      TarjanDependencyGraphCycles.of({
        nodeIds: ['A', 'B'],
        edges: [Edges.blocked('A', 'A'), Edges.blocked('B', 'A')],
      }),
    ).toEqual([['A']]);
  });

  it('ignores edges through a ticket it was not given', () => {
    expect(
      TarjanDependencyGraphCycles.of({
        nodeIds: ['A'],
        edges: [Edges.blocked('A', 'B'), Edges.blocked('B', 'A')],
      }),
    ).toEqual([]);
  });
});
