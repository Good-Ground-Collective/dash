import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** A workspace's stage, priority and due date mappings. */
export class MappingCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /objectives/mappings',
        list: true,
        call: () => ({ url: '/objectives/mappings' }),
      },
      {
        route: 'GET /objectives/mappings/:mappingId',
        call: (t) => ({ url: MappingCases.mapping(t) }),
      },
    ];
  }

  static writes(): RouteCase[] {
    const field = { id: 'other', name: 'other' };
    return [
      {
        route: 'PUT /objectives/mappings/:mappingId/stages/:stage',
        call: (t) => ({
          url: `${MappingCases.mapping(t)}/stages/done`,
          payload: { values: ['status:other'], source: 'label' },
        }),
      },
      {
        route: 'PUT /objectives/mappings/:mappingId/priority',
        call: (t) => ({
          url: `${MappingCases.mapping(t)}/priority`,
          payload: { field },
        }),
      },
      {
        route: 'PUT /objectives/mappings/:mappingId/priority/:priority',
        call: (t) => ({
          url: `${MappingCases.mapping(t)}/priority/P2`,
          payload: { values: ['other'] },
        }),
      },
      {
        route: 'PUT /objectives/mappings/:mappingId/due-date',
        call: (t) => ({
          url: `${MappingCases.mapping(t)}/due-date`,
          payload: { field },
        }),
      },
    ];
  }

  private static mapping(t: IsolationSide): string {
    return `/objectives/mappings/${t.id(80)}`;
  }
}
