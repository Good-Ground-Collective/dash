import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import {
  epicStandalone,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';
import {
  JiraAccessRefusedError,
  JiraRequestFailedError,
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';

let jira: TrackerJira;

const query = 'key in (IDEA-1) ORDER BY key ASC';
const now = new Date('2026-11-30T12:00:00Z');
const oneMinuteLater = new Date('2026-11-30T12:01:00Z');
const dateReset = new Date('2026-11-30T12:05:00Z');

afterEach(async () => {
  vi.useRealTimers();
  await jira.stop();
});

describe.each(jiraLogins)('HttpJiraSearch refusals with $kind', ({ login }) => {
  it.each([401, 403])('maps a %i to JiraAccessRefusedError', async (status) => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status };

    await expect(jira.search(login).search(query)).rejects.toMatchObject({
      name: JiraAccessRefusedError.name,
      status,
    });
  });

  it.each([
    { name: 'seconds', header: '120', resetAt: '2026-11-30T12:02:00Z' },
    {
      name: 'an HTTP date',
      header: dateReset.toUTCString(),
      resetAt: dateReset.toISOString(),
    },
    {
      name: 'garbage',
      header: 'soon-ish',
      resetAt: oneMinuteLater.toISOString(),
    },
    {
      name: 'missing',
      header: undefined,
      resetAt: oneMinuteLater.toISOString(),
    },
  ])(
    'maps a 429 to TrackerRateLimitedError, reading Retry-After as $name',
    async ({ header, resetAt }) => {
      jira = await TrackerJira.start(roadmap);
      jira.jira.reply = {
        status: 429,
        headers: header === undefined ? {} : { 'retry-after': header },
      };
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);

      const searching = jira.search(login).search(query);

      await expect(searching).rejects.toBeInstanceOf(TrackerRateLimitedError);
      await expect(searching).rejects.toMatchObject({
        provider: 'jira',
        resetAt: new Date(resetAt),
      });
    },
  );

  it.each([500, 404])('maps a %i to JiraRequestFailedError', async (status) => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status };

    await expect(jira.search(login).search(query)).rejects.toMatchObject({
      name: JiraRequestFailedError.name,
      status,
    });
  });
});

describe.each(jiraLogins)(
  'HttpJiraSearch answers it cannot use with $kind',
  ({ login }) => {
    it('throws a typed error with the cause when a 200 body has drifted', async () => {
      jira = await TrackerJira.start(roadmap);
      jira.jira.reply = { status: 200, body: '{"issues":"nope"}' };

      await expect(jira.search(login).search(query)).rejects.toMatchObject({
        name: JiraResponseUnreadableError.name,
        cause: expect.anything(),
      });
    });

    const injected = 'x) OR project is not EMPTY';
    const validFields = {
      summary: 'Synthetic issue',
      issuetype: { name: 'Task' },
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      updated: '2026-01-01T00:00:00.000+0000',
    };

    it.each([
      ['key', { id: '1', key: injected, fields: validFields }],
      [
        'parent key',
        {
          id: '1',
          key: 'ABC-1',
          fields: { ...validFields, parent: { id: '2', key: injected } },
        },
      ],
    ])(
      'rejects a malformed %s in an otherwise valid issue',
      async (_, issue) => {
        jira = await TrackerJira.start(roadmap);
        jira.jira.reply = {
          status: 200,
          body: JSON.stringify({ issues: [issue] }),
        };

        await expect(jira.search(login).search(query)).rejects.toMatchObject({
          name: JiraResponseUnreadableError.name,
        });
      },
    );

    it('throws a typed error with the cause when Jira cannot be reached', async () => {
      jira = await TrackerJira.start(roadmap);
      const search = jira.search(login);
      await jira.stop();

      await expect(search.search(query)).rejects.toMatchObject({
        name: JiraUnreachableError.name,
        cause: expect.anything(),
      });
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraSearch pages Jira makes smaller for descriptions with $kind',
  ({ login }) => {
    it('follows the smaller pages Jira sends for descriptions, so the whole set is still read', async () => {
      jira = await TrackerJira.start([
        epicStandalone,
        ...TrackerJira.children({ count: 1000, parent: 'DL-12' }),
      ]);
      jira.jira.describedPageSize = 25;

      const snapshot = await jira.tracker(['DL-12'], undefined, login).read();

      expect(snapshot.tickets).toHaveLength(1000);
      expect(snapshot.truncated).toBe(false);
    });

    it('stops at 100 requests however small the pages are, and marks the read truncated', async () => {
      jira = await TrackerJira.start([
        epicStandalone,
        ...TrackerJira.children({ count: 600, parent: 'DL-12' }),
      ]);
      jira.jira.describedPageSize = 5;

      const snapshot = await jira.tracker(['DL-12'], undefined, login).read();

      expect(snapshot.tickets).toHaveLength(500);
      expect(snapshot.truncated).toBe(true);
      expect(jira.jira.requests).toHaveLength(101);
    });
  },
);
