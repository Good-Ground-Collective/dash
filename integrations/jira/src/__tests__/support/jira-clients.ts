import type { SiteLogin } from '@dash/integrations-core';
import { expect, vi } from 'vitest';

import { HttpJiraFieldLookup } from '#src/services/jira-field-lookup/jira-field-lookup.ts';
import { JiraFollowableWorkSearch } from '#src/services/jira-followable-work/jira-followable-work-search.ts';
import { JiraFollowedWorkTracker } from '#src/services/jira-followed-work/jira-followed-work-tracker.ts';
import { HttpJiraMentionReader } from '#src/services/jira-mention-reader/jira-mention-reader.ts';
import { HttpJiraSearch } from '#src/services/jira-search/jira-search.ts';
import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';
import { JiraSiteFieldReader } from '#src/services/jira-site-fields/jira-site-field-reader.ts';

interface JiraAsk {
  site: string;
  login: SiteLogin;
  fetch: typeof fetch;
}

const get = { path: '/rest/api/3/field', init: {} };
const search = {
  path: '/rest/api/3/search/jql',
  init: { method: 'POST', body: expect.any(String) },
  contentType: 'application/json',
};

/**
 * Every client that signs in with either kind of login, one call of each, and what that call
 * sends besides the login.
 */
export const jiraClients = [
  {
    client: 'the search',
    sends: [search],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new HttpJiraSearch({ site, ...login, fetch }).search('key in (DL-1)'),
  },
  {
    client: 'the field lookup',
    sends: [get],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new HttpJiraFieldLookup({ site, ...login, fetch }).engineerFields(),
  },
  {
    client: 'the mention reader',
    sends: [search],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new HttpJiraMentionReader({ fetch }).read({
        site,
        ...login,
        accountId: 'acct-ada',
        since: '2026-12-01T11:00:00.000Z',
      }),
  },
  {
    client: 'the login check',
    sends: [
      {
        path: '/rest/api/3/myself',
        init: { redirect: 'manual', signal: expect.any(AbortSignal) },
      },
    ],
    ask: async ({ site, login, fetch }: JiraAsk) => {
      vi.stubGlobal('fetch', fetch);
      return new JiraSiteCredentialInspector().inspect({ site, ...login });
    },
  },
  {
    client: 'the followable work search',
    sends: [search],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new JiraFollowableWorkSearch({ fetch }).find({
        site,
        ...login,
        text: 'work',
      }),
  },
  {
    client: 'the followed work tracker',
    sends: [get, search],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new JiraFollowedWorkTracker({ fetch }).read({
        site,
        ...login,
        followedKeys: ['DL-1'],
      }),
  },
  {
    client: 'the site field reader',
    sends: [get],
    ask: async ({ site, login, fetch }: JiraAsk) =>
      new JiraSiteFieldReader({ fetch }).mappableFields({ site, ...login }),
  },
];
