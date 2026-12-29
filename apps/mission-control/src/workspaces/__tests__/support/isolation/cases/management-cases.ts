import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import {
  cyId,
  type IsolationSide,
} from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** The management of a workspace, its members and its invites. */
export class ManagementCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/workspaces/settings',
        list: true,
        ownEmpty: 'settings name nothing of their workspace',
        call: () => ({ url: '/api/workspaces/settings' }),
      },
      {
        route: 'GET /api/workspaces/invites',
        list: true,
        ownEmpty: 'an invite row holds its role and expiry',
        call: () => ({ url: '/api/workspaces/invites' }),
      },
      {
        route: 'GET /api/workspaces/:id/members',
        membershipBound: true,
        call: (t) => ({ url: `${ManagementCases.workspace(t)}/members` }),
        refusal: {
          status: [404],
          because: 'not found',
        },
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      {
        route: 'PATCH /api/workspaces/:id',
        membershipBound: true,
        call: (t) => ({
          url: ManagementCases.workspace(t),
          payload: { name: 'renamed' },
        }),
      },
      {
        route: 'DELETE /api/workspaces/:id',
        membershipBound: true,
        call: (t) => ({ url: ManagementCases.workspace(t) }),
      },
      {
        route: 'PATCH /api/workspaces/:id/members/:userId',
        membershipBound: true,
        call: (t) => ({
          url: `${ManagementCases.workspace(t)}/members/${cyId}`,
          payload: { role: 'member' },
        }),
      },
      {
        route: 'DELETE /api/workspaces/:id/members/:userId',
        membershipBound: true,
        call: (t) => ({
          url: `${ManagementCases.workspace(t)}/members/${cyId}`,
        }),
      },
      {
        route: 'POST /api/workspaces/:id/leave',
        membershipBound: true,
        call: (t) => ({ url: `${ManagementCases.workspace(t)}/leave` }),
      },
      {
        route: 'PUT /api/workspaces/settings',
        refusal: {
          status: [200, 403],
          because:
            'the body names no workspace, so what is saved is the caller’s own, if their role there allows it',
        },
        call: () => ({
          url: '/api/workspaces/settings',
          payload: {
            briefingMonthlyBudgetUsd: 1,
            summaryMonthlyBudgetUsd: null,
            mentionMonthlyBudgetUsd: null,
            reviewPickMonthlyBudgetUsd: null,
            briefingModel: null,
            briefingHours: null,
            timeZone: null,
          },
        }),
      },
      ...ManagementCases.invites(),
    ];
  }

  private static invites(): RouteCase[] {
    return [
      {
        route: 'DELETE /api/workspaces/invites/:id',
        call: (t) => ({ url: `/api/workspaces/invites/${t.id(60)}` }),
      },
      {
        route: 'POST /api/workspaces/invites',
        refusal: {
          status: [201],
          because: 'the body names no workspace, so the invite is the caller’s',
        },
        call: () => ({
          url: '/api/workspaces/invites',
          payload: { role: 'member' },
        }),
      },
      {
        route: 'POST /api/workspaces/active',
        membershipBound: true,
        call: (t) => ({
          url: '/api/workspaces/active',
          payload: { workspaceId: t.workspaceId },
        }),
      },
    ];
  }

  private static workspace(t: IsolationSide): string {
    return `/api/workspaces/${t.workspaceId}`;
  }
}
