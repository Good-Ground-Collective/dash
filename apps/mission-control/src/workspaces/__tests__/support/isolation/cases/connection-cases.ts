import { ConnectionArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/connection-arrangements.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';

const githubToken = `ghp_${'x'.repeat(36)}`;

/** Connections, their credentials and what a member sets on each. */
export class ConnectionCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/github/guests',
        list: true,
        call: () => ({ url: '/api/github/guests' }),
      },
      ...ConnectionCases.jiraReads(),
      {
        route: 'GET /api/connections/:id/github-project-follows',
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/github-project-follows`,
        }),
      },
      {
        route: 'GET /api/connections/:id/github-projects',
        arrange: (stage) => ConnectionArrangements.githubProjects(stage),
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/github-projects`,
        }),
      },
      {
        route: 'GET /api/connections/:id/projects-token',
        ownEmpty: 'no token is stored, and a status names nothing',
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/projects-token`,
        }),
      },
      {
        route:
          'GET /integrations/github/connections/:connectionId/ticket-links',
        call: (t) => ({
          url: `${ConnectionCases.links(t.id(20))}/ticket-links`,
        }),
      },
      {
        route: 'GET /integrations/github/connections/:connectionId/review-bots',
        call: (t) => ({
          url: `${ConnectionCases.links(t.id(20))}/review-bots`,
        }),
      },
      ...ConnectionCases.installs(),
    ];
  }

  static writes(): RouteCase[] {
    return [
      ...ConnectionCases.guests(),
      ...ConnectionCases.follows(),
      ...ConnectionCases.webhooks(),
      ...ConnectionCases.serviceAccounts(),
      ...ConnectionCases.apps(),
      ...ConnectionCases.settings(),
    ];
  }

  private static jiraReads(): RouteCase[] {
    return [
      {
        route: 'GET /api/jira/sites',
        list: true,
        call: () => ({ url: '/api/jira/sites' }),
      },
      {
        route: 'GET /api/jira/agent-access',
        list: true,
        call: () => ({ url: '/api/jira/agent-access' }),
      },
      {
        route: 'GET /api/jira/agent-access/:site/service-account',
        call: (t) => ({ url: ConnectionCases.serviceAccount(t.marker) }),
      },
      {
        route: 'GET /api/jira/sites/:id/webhook',
        ownEmpty: 'a webhook state names nothing of its site',
        call: (t) => ({ url: `/api/jira/sites/${t.id(24)}/webhook` }),
      },
      {
        route: 'GET /api/jira/sites/:id/follows',
        call: (t) => ({ url: `/api/jira/sites/${t.id(24)}/follows` }),
      },
      {
        route: 'GET /api/jira/sites/:id/follow-search',
        arrange: (stage) => ConnectionArrangements.jiraSite(stage),
        call: (t) => ({
          url: `/api/jira/sites/${t.id(24)}/follow-search?q=abc`,
        }),
      },
    ];
  }

  private static installs(): RouteCase[] {
    return [
      {
        route: 'GET /integrations/github/connect',
        list: true,
        call: () => ({ url: '/integrations/github/connect' }),
      },
      {
        route: 'GET /integrations/github/accounts',
        list: true,
        ownEmpty: 'the accounts come from GitHub, which is faked',
        call: () => ({ url: '/integrations/github/accounts' }),
      },
      {
        route: 'GET /integrations/github/accounts/lookup',
        list: true,
        ownEmpty: 'the account comes from GitHub, which is faked',
        call: () => ({
          url: '/integrations/github/accounts/lookup?login=nobody',
        }),
      },
    ];
  }

  private static guests(): RouteCase[] {
    return [
      {
        route: 'DELETE /api/github/guests/:id',
        call: (t) => ({ url: `/api/github/guests/${t.id(26)}` }),
      },
      {
        route: 'POST /api/github/guests',
        arrange: (stage) => ConnectionArrangements.newGuest(stage),
        refusal: {
          status: [201],
          because: 'the body names no workspace, and adds only to the caller',
        },
        call: () => ({
          url: '/api/github/guests',
          payload: { organization: 'shared-org', token: githubToken },
        }),
      },
      {
        route: 'DELETE /api/jira/sites/:id',
        call: (t) => ({ url: `/api/jira/sites/${t.id(24)}` }),
      },
      {
        route: 'POST /api/jira/sites',
        arrange: (stage) => ConnectionArrangements.newJiraSite(stage),
        refusal: {
          status: [201],
          because: 'the body names no workspace, and adds only to the caller',
        },
        call: () => ({
          url: '/api/jira/sites',
          payload: {
            site: 'sharedsite',
            email: 'shared@example.com',
            token: `ATATT3${'x'.repeat(180)}`,
          },
        }),
      },
    ];
  }

  private static webhooks(): RouteCase[] {
    return [
      {
        route: 'POST /api/jira/sites/:id/webhook',
        arrange: (stage) => ConnectionArrangements.newJiraWebhook(stage),
        call: (t) => ({ url: `/api/jira/sites/${t.id(24)}/webhook` }),
      },
      {
        route: 'POST /api/jira/sites/:id/webhook/rotate',
        arrange: (stage) => ConnectionArrangements.jiraWebhook(stage),
        call: (t) => ({ url: `/api/jira/sites/${t.id(24)}/webhook/rotate` }),
      },
    ];
  }

  private static serviceAccounts(): RouteCase[] {
    return [
      {
        route: 'PUT /api/jira/agent-access/:site/service-account',
        arrange: (stage) => ConnectionArrangements.serviceAccount(stage),
        call: (t) => ({
          url: ConnectionCases.serviceAccount(t.marker),
          payload: { clientId: 'client', clientSecret: 'synthetic-secret' },
        }),
      },
      {
        route: 'POST /api/jira/agent-access/:site/service-account/check',
        arrange: (stage) => ConnectionArrangements.keptServiceAccount(stage),
        call: (t) => ({
          url: `${ConnectionCases.serviceAccount(t.marker)}/check`,
        }),
      },
      {
        route: 'DELETE /api/jira/agent-access/:site/service-account',
        call: (t) => ({ url: ConnectionCases.serviceAccount(t.marker) }),
      },
    ];
  }

  private static apps(): RouteCase[] {
    const url = (site: string) => `/api/jira/agent-access/${site}/app`;
    return [
      {
        route: 'PUT /api/jira/agent-access/:site/app',
        arrange: (stage) => ConnectionArrangements.installedApp(stage),
        call: (t) => ({ url: url(t.marker) }),
      },
      {
        route: 'DELETE /api/jira/agent-access/:site/app',
        call: (t) => ({ url: url(t.marker) }),
      },
    ];
  }

  private static serviceAccount(site: string): string {
    return `/api/jira/agent-access/${site}/service-account`;
  }

  private static follows(): RouteCase[] {
    return [
      {
        route: 'POST /api/jira/sites/:id/follows',
        call: (t) => ({
          url: `/api/jira/sites/${t.id(24)}/follows`,
          payload: { key: 'ABC-2', summary: 'other', kind: 'epic' },
        }),
      },
      {
        route: 'DELETE /api/jira/sites/:id/follows/:key',
        call: (t) => ({
          url: `/api/jira/sites/${t.id(24)}/follows/${t.marker.toUpperCase()}-1`,
        }),
      },
      {
        route: 'POST /api/connections/:id/github-project-follows',
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/github-project-follows`,
          payload: {
            id: 'PVT_other',
            number: 2,
            title: 'other',
            owner: 'someone',
          },
        }),
      },
      {
        route: 'DELETE /api/connections/:id/github-project-follows/:projectId',
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/github-project-follows/project-${t.marker}`,
        }),
      },
    ];
  }

  private static settings(): RouteCase[] {
    return [
      {
        route: 'PUT /api/connections/:id/projects-token',
        arrange: (stage) => ConnectionArrangements.projectsToken(stage),
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/projects-token`,
          payload: { token: githubToken },
        }),
      },
      {
        route: 'DELETE /api/connections/:id/projects-token',
        call: (t) => ({
          url: `${ConnectionCases.connection(t.id(20))}/projects-token`,
        }),
      },
      {
        route:
          'POST /integrations/github/connections/:connectionId/ticket-links',
        call: (t) => ({
          url: `${ConnectionCases.links(t.id(20))}/ticket-links`,
          payload: {
            prefix: 'NEW',
            urlTemplate: 'https://example.com/<num>',
          },
        }),
      },
      {
        route:
          'DELETE /integrations/github/connections/:connectionId/ticket-links/:ruleId',
        call: (t) => ({
          url: `${ConnectionCases.links(t.id(20))}/ticket-links/${t.id(61)}`,
        }),
      },
      {
        route: 'PUT /integrations/github/connections/:connectionId/review-bots',
        call: (t) => ({
          url: `${ConnectionCases.links(t.id(20))}/review-bots`,
          payload: { logins: ['somebot'] },
        }),
      },
    ];
  }

  private static connection(id: string): string {
    return `/api/connections/${id}`;
  }

  private static links(id: string): string {
    return `/integrations/github/connections/${id}`;
  }
}
