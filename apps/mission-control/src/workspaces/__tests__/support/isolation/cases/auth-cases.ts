import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';

const auth = '/api/auth';
const accounts = `${auth}/service-accounts`;
const keys = `${auth}/api-key`;

/** The endpoints Better Auth serves that read or change a workspace's service accounts and keys, or a session's workspace. */
export class AuthCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/auth/service-accounts/list',
        list: true,
        call: () => ({ url: `${accounts}/list` }),
      },
      {
        route: 'GET /api/auth/api-key/get',
        closed: { status: 404, code: 'NOT_FOUND' },
        refusal: {
          status: [401, 403, 404],
          because: 'the plugin refuses a key that isn’t the caller’s',
        },
        call: (t) => ({ url: `${keys}/get?id=${t.id(90)}` }),
      },
      {
        route: 'GET /api/auth/api-key/list',
        closed: { status: 404, code: 'NOT_FOUND' },
        call: () => ({ url: `${keys}/list` }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      ...AuthCases.serviceAccounts(),
      ...AuthCases.closed(),
      ...AuthCases.devices(),
    ];
  }

  private static serviceAccounts(): RouteCase[] {
    return [
      {
        route: 'POST /api/auth/service-accounts/create',
        refusal: {
          status: [200, 409],
          because:
            'the body names no workspace, so the account is the caller’s',
        },
        call: (_, own) => ({
          url: `${accounts}/create`,
          payload: {
            kind: 'agent',
            agentName: `new-${own.tag}`,
            name: 'another agent',
            description: 'another agent',
            scopes: ['heartbeat:write'],
          },
        }),
      },
      {
        route: 'PATCH /api/auth/service-accounts/update',
        call: (t) => ({
          url: `${accounts}/update`,
          payload: {
            serviceAccountId: t.id(11),
            name: 'changed',
            description: 'changed',
            scopes: ['heartbeat:write'],
          },
        }),
      },
      {
        route: 'POST /api/auth/service-accounts/revoke',
        call: (t) => ({
          url: `${accounts}/revoke`,
          payload: { serviceAccountId: t.id(11) },
        }),
      },
      {
        route: 'POST /api/auth/service-accounts/keys/create',
        call: (t) => ({
          url: `${accounts}/keys/create`,
          payload: { serviceAccountId: t.id(11) },
        }),
      },
      {
        route: 'POST /api/auth/service-accounts/keys/revoke',
        call: (t) => ({
          url: `${accounts}/keys/revoke`,
          payload: { keyId: t.id(91) },
        }),
      },
    ];
  }

  private static closed(): RouteCase[] {
    const closed = {
      closed: { status: 404, code: 'NOT_FOUND' },
    };
    return [
      {
        ...closed,
        route: 'POST /api/auth/api-key/create',
        call: () => ({ url: `${keys}/create`, payload: { name: 'mine' } }),
      },
      {
        ...closed,
        route: 'POST /api/auth/api-key/update',
        call: (t) => ({
          url: `${keys}/update`,
          payload: { keyId: t.id(91), name: 'changed' },
        }),
      },
      {
        ...closed,
        route: 'POST /api/auth/api-key/delete',
        call: (t) => ({ url: `${keys}/delete`, payload: { keyId: t.id(91) } }),
      },
      {
        ...closed,
        route: 'POST /api/auth/update-session',
        closed: { status: 400, code: 'FIELD_NOT_ALLOWED' },
        call: (t) => ({
          url: `${auth}/update-session`,
          payload: { activeWorkspaceId: t.workspaceId },
        }),
      },
    ];
  }

  private static devices(): RouteCase[] {
    return ['GET ', 'POST /approve', 'POST /deny', 'POST /token'].map(
      (endpoint) => {
        const [method, path = ''] = endpoint.split(' ');
        return {
          route: `${method} ${auth}/device${path}`,
          closed: { status: 404, code: 'NOT_FOUND' },
          call: () => ({ url: `${auth}/device${path}` }),
        };
      },
    );
  }
}
