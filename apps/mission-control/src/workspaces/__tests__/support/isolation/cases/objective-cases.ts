import { AgentArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/agent-arrangements.ts';
import { FeedArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/feed-arrangements.ts';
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
      ...['/objectives/orphans', '/objectives/field-mapping'].map((url) => ({
        route: `GET ${url}`,
        list: true,
        call: () => ({ url }),
      })),
      {
        route: 'GET /objectives/status-stages',
        list: true,
        ownEmpty: 'it lists no status',
        call: () => ({ url: '/objectives/status-stages' }),
      },
      {
        route: 'GET /objectives/settings',
        list: true,
        ownEmpty: 'the filter names providers only',
        call: () => ({ url: '/objectives/settings' }),
      },
      {
        route: 'GET /objectives/field-mapping/fields',
        arrange: (stage) => FeedArrangements.trackerFields(stage),
        call: (t) => ({
          url: `/objectives/field-mapping/fields?connectionId=${t.id(20)}&scopeNodeId=${t.marker}-org`,
        }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      ...ObjectiveCases.objectives(),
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
        route: 'POST /objectives/:id/mission/start',
        arrange: (stage) => AgentArrangements.readyBench(stage),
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
        route: 'POST /objectives/:id/mission/stop',
        call: (t) => ({ url: `${ObjectiveCases.epic(t)}/mission/stop` }),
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
      ...ObjectiveCases.stages(),
      ...ObjectiveCases.fields(),
    ];
  }

  private static stages(): RouteCase[] {
    const named = (t: IsolationSide) => ({
      connectionId: t.id(20),
      scopeNodeId: 'N_shared',
      statusName: `${t.marker} todo`,
    });
    return [
      {
        route: 'PUT /objectives/status-stages',
        closed: { status: 404, code: 'STATUS_NOT_FOUND' },
        call: (t) => ({
          url: '/objectives/status-stages',
          payload: { ...named(t), stage: 'done' },
        }),
      },
      {
        route: 'DELETE /objectives/status-stages',
        closed: { status: 404, code: 'STATUS_NOT_FOUND' },
        call: (t) => ({
          url: `/objectives/status-stages?${new URLSearchParams(named(t)).toString()}`,
        }),
      },
    ];
  }

  private static fields(): RouteCase[] {
    const field = { id: 'other', name: 'other' };
    const named = (t: IsolationSide) => ({
      setting: 'field',
      connectionId: t.id(20),
      scopeNodeId: `${t.marker}-org`,
      kind: 'priority',
    });
    return [
      {
        route: 'PUT /objectives/field-mapping',
        call: (t) => ({
          url: '/objectives/field-mapping',
          payload: { ...named(t), field },
        }),
      },
      {
        route: 'PUT /objectives/field-mapping',
        controlByCy: true,
        call: (t) => ({
          url: '/objectives/field-mapping',
          payload: {
            ...named(t),
            connectionId: t.id(27),
            scopeNodeId: `${t.marker}-cyorg`,
            field,
          },
        }),
      },
      {
        route: 'DELETE /objectives/field-mapping',
        controlByCy: true,
        call: (t) => ({
          url: `/objectives/field-mapping?${new URLSearchParams({
            ...named(t),
            connectionId: t.id(27),
            scopeNodeId: `${t.marker}-cyorg`,
          }).toString()}`,
        }),
      },
      {
        route: 'DELETE /objectives/field-mapping',
        call: (t) => ({
          url: `/objectives/field-mapping?${new URLSearchParams(named(t)).toString()}`,
        }),
      },
    ];
  }

  private static epic(t: IsolationSide): string {
    return `/objectives/E_${t.marker}`;
  }
}
