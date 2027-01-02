import { AgentArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/agent-arrangements.ts';
import { MappingCases } from '#src/workspaces/__tests__/support/isolation/cases/mapping-cases.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** Objectives, their overlays, missions, notes and trackers’ mappings. */
export class ObjectiveCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /objectives',
        list: true,
        call: () => ({ url: '/objectives' }),
      },
      ...ObjectiveCases.oneObjective(),
      ...MappingCases.reads(),
      {
        route: 'GET /objectives/orphans',
        list: true,
        call: () => ({ url: '/objectives/orphans' }),
      },
      {
        route: 'GET /objectives/settings',
        list: true,
        ownEmpty: 'the filter names providers only',
        call: () => ({ url: '/objectives/settings' }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      ...ObjectiveCases.objectives(),
      ...ObjectiveCases.missions(),
      ...ObjectiveCases.settings(),
      ...MappingCases.writes(),
    ];
  }

  private static oneObjective(): RouteCase[] {
    const unnamed = [
      '/activity',
      '/attention',
      '/detail',
      '/mission/readiness',
    ];
    return [
      '',
      '/activity',
      '/attention',
      '/detail',
      '/mission',
      '/mission/readiness',
      '/notes',
      '/tasks',
    ].map((suffix) => {
      const read: RouteCase = {
        route: `GET /objectives/:id${suffix}`,
        call: (t) => ({
          url: `${ObjectiveCases.epic(t)}${suffix}${suffix === '/mission/readiness' ? `?agentId=${t.id(30)}` : ''}`,
        }),
      };
      if (suffix === '/tasks') {
        read.refusal = {
          status: [200],
          because: 'it lists only threads of the caller’s own workspace',
        };
      }
      if (unnamed.includes(suffix)) {
        read.ownEmpty = 'nothing seeded under the objective names it';
      }
      return read;
    });
  }

  private static objectives(): RouteCase[] {
    return [
      {
        route: 'PATCH /objectives/:id/overlay',
        call: (t) => ({
          url: `${ObjectiveCases.epic(t)}/overlay`,
          payload: { parked: true },
        }),
      },
      {
        route: 'POST /objectives/:id/sync',
        call: (t) => ({ url: `${ObjectiveCases.epic(t)}/sync` }),
      },
      {
        route: 'PATCH /objectives/:id/notes/:noteId',
        call: (t) => ({
          url: `/objectives/E_shared/notes/${t.id(41)}`,
          payload: { choice: 'other' },
        }),
      },
      {
        route: 'DELETE /objectives/:id/notes/:noteId',
        call: (t) => ({ url: `/objectives/E_shared/notes/${t.id(41)}` }),
      },
      {
        route: 'POST /objectives/:id/notes/seen',
        call: (t) => ({
          url: `${ObjectiveCases.epic(t)}/notes/seen`,
          payload: { readAt: '2026-06-01T00:00:00Z' },
        }),
      },
      {
        route: 'POST /objectives/orphans/:nodeId/resolve',
        call: (t) => ({
          url: `/objectives/orphans/gone_${t.marker}/resolve`,
          payload: { action: 'delete' },
        }),
      },
    ];
  }

  private static missions(): RouteCase[] {
    return [
      {
        route: 'POST /objectives/:id/mission/start',
        arrange: (stage) => AgentArrangements.startingAgent(stage),
        call: (t) => ({
          url: `${ObjectiveCases.epic(t)}/mission/start`,
          payload: {
            benchId: t.id(10),
            agentId: t.id(30),
            trustedLogins: ['someone'],
            baseBranch: 'main',
            ticketsInFlight: 1,
          },
        }),
      },
      {
        route: 'POST /objectives/:id/mission/prepare',
        arrange: (stage) => AgentArrangements.preparingAgent(stage),
        call: (t) => ({
          url: `${ObjectiveCases.epic(t)}/mission/prepare`,
          payload: { benchId: t.id(10), agentId: t.id(30) },
        }),
      },
      {
        route: 'POST /objectives/:id/mission/stop',
        call: (t) => ({ url: `${ObjectiveCases.epic(t)}/mission/stop` }),
      },
    ];
  }

  private static settings(): RouteCase[] {
    return [
      {
        route: 'PUT /objectives/settings',
        refusal: {
          status: [200],
          because: 'the filter belongs to the person and names providers only',
        },
        call: () => ({
          url: '/objectives/settings',
          payload: { show: [], priority: [], due: [], source: [] },
        }),
      },
    ];
  }

  private static epic(t: IsolationSide): string {
    return `/objectives/E_${t.marker}`;
  }
}
