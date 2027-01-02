import { describe, expect, it } from 'vitest';
import { JiraAgentStandings } from '#lib/connections/agent-access/jira-agent-standings.ts';
import { JiraAgentSites } from './support/jira-agent-sites.ts';

describe('JiraAgentStandings.app', () => {
  it.each([
    [false, 'Not installed'],
    [true, 'Not connected'],
  ])('with no connection and installed %s says %s', (installed, label) => {
    const site = JiraAgentSites.bare({
      app: { installed, connection: null },
    });

    expect(JiraAgentStandings.app(site).pill).toEqual({
      label,
      tone: 'neutral',
    });
  });

  it.each([
    ['app-removed', 'Removed', 'The app was removed from Jira.'],
    ['app-broken', 'Failing', 'Jira refused the app’s login.'],
    ['app-login-expired', 'Expired', 'The app’s login expired.'],
  ] as const)('says what %s means', (problem, label, sentence) => {
    const standing = JiraAgentStandings.app(JiraAgentSites.connected(problem));

    expect(standing).toEqual({
      pill: { label, tone: 'warn' },
      problem: sentence,
      missing: [],
    });
  });

  it('lists what it lacks by the Jira names', () => {
    const site = JiraAgentSites.bare({
      access: 'app',
      working: true,
      app: {
        installed: true,
        connection: {
          problem: null,
          missingPermissions: ['browse-projects', 'modify-reporter'],
        },
      },
    });

    expect(JiraAgentStandings.app(site)).toEqual({
      pill: { label: 'Lacks permissions', tone: 'warn' },
      problem: null,
      missing: ['Browse Projects', 'Modify Reporter'],
    });
  });
});

describe('JiraAgentStandings.serviceAccount', () => {
  it('says Not added without one', () => {
    const standing = JiraAgentStandings.serviceAccount(JiraAgentSites.bare());

    expect(standing.pill).toEqual({ label: 'Not added', tone: 'neutral' });
  });

  it.each([
    ['sign-in-refused', 'Atlassian refused the client ID and secret.'],
    ['no-site-access', 'The account can’t reach the site.'],
  ] as const)('says what %s means', (reason, sentence) => {
    const site = JiraAgentSites.bare({
      access: 'service-account',
      serviceAccount: JiraAgentSites.account({ broken: { reason } }),
    });

    expect(JiraAgentStandings.serviceAccount(site).problem).toBe(sentence);
  });

  it('takes an unbroken account that gives a connected site no login as unreadable', () => {
    const site = JiraAgentSites.bare({
      access: 'service-account',
      serviceAccount: JiraAgentSites.account(),
    });

    expect(JiraAgentStandings.serviceAccount(site)).toMatchObject({
      pill: { label: 'Failing' },
      problem: 'Dash can’t read the stored secret.',
    });
  });

  it('says nothing is wrong with one on a site no longer connected', () => {
    const site = JiraAgentSites.bare({
      siteConnected: false,
      access: 'service-account',
      serviceAccount: JiraAgentSites.account(),
    });

    expect(JiraAgentStandings.serviceAccount(site).problem).toBeNull();
  });
});

describe('a site no longer connected', () => {
  const site = JiraAgentSites.bare({
    siteConnected: false,
    access: 'app',
    app: {
      installed: true,
      connection: { problem: null, missingPermissions: [] },
    },
    serviceAccount: JiraAgentSites.account(),
  });

  it.each([
    ['app', JiraAgentStandings.app(site)],
    ['service account', JiraAgentStandings.serviceAccount(site)],
  ])('doesn’t say a healthy %s login works', (_login, standing) => {
    expect(standing.pill).toEqual({ label: 'Not in use', tone: 'neutral' });
  });
});

describe('JiraAgentStandings.summary', () => {
  it.each([
    ['Agents use the Dash app.', { access: 'app', working: true }],
    [
      'Agents use the service account.',
      { access: 'service-account', working: true },
    ],
    ['Agents can’t use this site.', { access: 'app', working: false }],
    ['This site is no longer connected.', { siteConnected: false }],
  ] as const)('says "%s"', (summary, changed) => {
    expect(JiraAgentStandings.summary(JiraAgentSites.bare(changed))).toBe(
      summary,
    );
  });
});

describe('JiraAgentStandings.inUse', () => {
  it('is the standing of the login in use', () => {
    expect(
      JiraAgentStandings.inUse(JiraAgentSites.connected(null)).pill.label,
    ).toBe('Connected');
  });

  it('is not connected for a site no longer connected', () => {
    const site = { ...JiraAgentSites.connected(null), siteConnected: false };

    expect(JiraAgentStandings.inUse(site).pill.label).toBe('Not connected');
  });
});
