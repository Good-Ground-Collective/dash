import { describe, expect, it } from 'vitest';
import { jiraAgentAccessListSchema } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';

const site = {
  site: 'example.atlassian.net',
  siteConnected: true,
  access: 'app',
  working: false,
  app: {
    installed: true,
    connection: {
      problem: 'app-suspended',
      missingPermissions: ['create-issues', 'link-issues'],
    },
  },
  serviceAccount: {
    clientId: 'client',
    accountName: 'Dash Bot',
    missingPermissions: [],
    broken: { since: '2026-01-01T00:00:00Z', reason: 'account-closed' },
  },
};

describe('jiraAgentAccessListSchema', () => {
  it('reads a permission and reasons it doesn’t know as unknown', () => {
    const [read] = jiraAgentAccessListSchema.parse({ sites: [site] }).sites;

    expect(read?.app.connection).toEqual({
      problem: 'unknown',
      missingPermissions: ['create-issues', 'unknown'],
    });
    expect(read?.serviceAccount?.broken).toEqual({ reason: 'unknown' });
  });

  it.each([
    ['nothing', {}],
    ['null', { installUrl: null }],
    ['an http link', { installUrl: 'http://example.com/install' }],
    ['a script', { installUrl: 'javascript:alert(1)' }],
  ])('reads an install link of %s as none', (_title, link) => {
    const list = jiraAgentAccessListSchema.parse({ sites: [], ...link });

    expect(list.installUrl).toBeNull();
  });

  it('keeps an https install link', () => {
    const installUrl = 'https://developer.atlassian.com/console/install/a?b=c';

    const list = jiraAgentAccessListSchema.parse({ sites: [], installUrl });

    expect(list.installUrl).toBe(installUrl);
  });
});
