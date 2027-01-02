import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { JiraAccessRefusedError } from '#src/errors.ts';
import { MentionJira } from '#src/services/jira-mention-reader/__tests__/support/mention-jira.ts';

const now = new Date('2026-12-01T12:00:00.000Z');
const query = {
  site: 'example.atlassian.net',
  accountId: 'acct-ada',
  since: '2026-12-01T11:00:00.000Z',
};
const sentSearchSchema = z.object({
  jql: z.string(),
  fields: z.array(z.string()),
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(jiraLogins)(
  'HttpJiraMentionReader asking with $kind',
  ({ login, addressFor, authorization }) => {
    it('searches the issues updated in a window that reaches back past the start of the read', async () => {
      const fetcher = MentionJira.answering({ issues: [], isLast: true });

      await MentionJira.read(fetcher, { ...query, ...login });

      const [url, init] = fetcher.mock.calls[0] ?? [];
      const sent = sentSearchSchema.parse(JSON.parse(String(init?.body)));
      expect(String(url)).toBe(
        `${addressFor(query.site)}/rest/api/3/search/jql`,
      );
      expect(new Headers(init?.headers).get('authorization')).toBe(
        authorization,
      );
      expect(sent.jql).toBe('updated >= -65m ORDER BY updated ASC');
      expect(sent.fields).toEqual(['summary', 'comment', 'updated']);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader what it keeps with $kind',
  ({ login }) => {
    it('keeps the comments since the read began that name the account, with author, link and time', async () => {
      const fetcher = MentionJira.answering({
        issues: [
          MentionJira.issue({
            key: 'DL-10',
            comments: [
              MentionJira.comment({
                id: '1',
                createdAt: '2026-12-01T11:30:00.000+0000',
                mentions: ['acct-ada'],
              }),
              MentionJira.comment({
                id: '2',
                createdAt: '2026-12-01T11:31:00.000+0000',
                mentions: ['acct-grace'],
              }),
              MentionJira.comment({
                id: '3',
                createdAt: '2026-12-01T09:00:00.000+0000',
                mentions: ['acct-ada'],
              }),
            ],
          }),
        ],
        isLast: true,
      });

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(read.truncated).toBe(false);
      expect(read.mentions).toMatchObject([
        {
          provider: 'jira',
          externalId: 'example.atlassian.net/comment/1',
          url: 'https://example.atlassian.net/browse/DL-10?focusedCommentId=1',
          kind: 'comment',
          author: {
            handle: 'acct-grace',
            name: 'Grace Example',
            accountType: 'atlassian',
          },
          subject: 'DL-10 Synthetic task DL-10',
          createdAt: '2026-12-01T11:30:00.000Z',
          mentions: [{ handle: 'acct-ada', quoted: false }],
        },
      ]);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader authors with $kind',
  ({ login }) => {
    it('reads an app account as the kind of author it is, for the rules to judge', async () => {
      const fetcher = MentionJira.answering({
        issues: [
          MentionJira.issue({
            key: 'DL-11',
            comments: [
              MentionJira.comment({
                id: '4',
                createdAt: '2026-12-01T11:40:00.000+0000',
                mentions: ['acct-ada'],
                author: {
                  accountId: 'acct-automation',
                  displayName: 'Automation for Jira',
                  accountType: 'app',
                },
              }),
            ],
          }),
        ],
        isLast: true,
      });

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(read.mentions[0]?.author).toEqual({
        handle: 'acct-automation',
        name: 'Automation for Jira',
        accountType: 'app',
      });
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader paging with $kind',
  ({ login, addressFor }) => {
    it('asks for the comments of an issue whose comments did not all come with the search', async () => {
      const fetcher = MentionJira.answering(
        {
          issues: [
            MentionJira.issue({ key: 'DL-12', comments: [], commentTotal: 40 }),
          ],
          isLast: true,
        },
        {
          comments: [
            MentionJira.comment({
              id: '9',
              createdAt: '2026-12-01T11:45:00.000+0000',
              mentions: ['acct-ada'],
            }),
          ],
        },
      );

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(String(fetcher.mock.calls[1]?.[0])).toBe(
        `${addressFor(query.site)}/rest/api/3/issue/DL-12/comment?orderBy=-created&maxResults=100`,
      );
      expect(read.mentions.map(({ externalId }) => externalId)).toEqual([
        'example.atlassian.net/comment/9',
      ]);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader following pages with $kind',
  ({ login }) => {
    it('follows the search to its next page and keeps a mention found there', async () => {
      const fetcher = MentionJira.answeringPages([
        {
          issues: [MentionJira.issue({ key: 'DL-20', comments: [] })],
          isLast: false,
          nextPageToken: 'page-1',
        },
        {
          issues: [
            MentionJira.issue({
              key: 'DL-21',
              comments: [
                MentionJira.comment({
                  id: '21',
                  createdAt: '2026-12-01T11:55:00.000+0000',
                  mentions: ['acct-ada'],
                }),
              ],
            }),
          ],
          isLast: true,
        },
      ]);

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(read.mentions.map(({ externalId }) => externalId)).toEqual([
        'example.atlassian.net/comment/21',
      ]);
      expect(read.truncated).toBe(false);
      expect(read.resumeFrom).toBeNull();
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader resuming with $kind',
  ({ login }) => {
    it('says where the next read starts when more was updated than the pages it may read', async () => {
      const fetcher = MentionJira.unendingPages({
        firstIssue: 30,
        updatedAt: (page) => `2026-12-01T11:${String(10 + page)}:00.000+0000`,
      });

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(fetcher).toHaveBeenCalledTimes(5);
      expect(read.truncated).toBe(true);
      expect(read.resumeFrom).toBe('2026-12-01T11:14:00.000Z');
    });

    it('still says where to go on when a page ends before the moment it was asked to read from', async () => {
      const fetcher = MentionJira.answering({
        issues: [
          MentionJira.issue({
            key: 'DL-40',
            comments: [],
            updated: '2026-12-01T10:00:00.000+0000',
          }),
        ],
        isLast: false,
        nextPageToken: 'page-1',
      });

      const read = await MentionJira.read(fetcher, { ...query, ...login });

      expect(read.truncated).toBe(true);
      expect(read.resumeFrom).toBe('2026-12-01T10:00:00.000Z');
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader continuing a cut-short read with $kind',
  ({ login }) => {
    it('moves a continued read forward when every page it reads ends before where it began', async () => {
      const fetcher = MentionJira.unendingPages({
        firstIssue: 50,
        updatedAt: (page) => `2026-12-01T11:2${String(page)}:00.000+0000`,
      });

      const read = await MentionJira.read(fetcher, {
        ...query,
        ...login,
        updatedFrom: '2026-12-01T11:30:00.000Z',
      });

      expect(read.truncated).toBe(true);
      expect(Date.parse(read.resumeFrom ?? '')).toBeGreaterThan(
        Date.parse('2026-12-01T11:30:00.000Z'),
      );
      expect(read.resumeFrom).toBe('2026-12-01T11:31:00.000Z');
    });

    it('searches a continued read from where it stopped, and still keeps comments written before that', async () => {
      const fetcher = MentionJira.answering({
        issues: [
          MentionJira.issue({
            key: 'DL-41',
            comments: [
              MentionJira.comment({
                id: '41',
                createdAt: '2026-12-01T11:10:00.000+0000',
                mentions: ['acct-ada'],
              }),
              MentionJira.comment({
                id: '42',
                createdAt: '2026-12-01T10:00:00.000+0000',
                mentions: ['acct-ada'],
              }),
            ],
          }),
        ],
        isLast: true,
      });

      const read = await MentionJira.read(fetcher, {
        ...query,
        ...login,
        updatedFrom: '2026-12-01T11:30:00.000Z',
      });

      const [, init] = fetcher.mock.calls[0] ?? [];
      expect(sentSearchSchema.parse(JSON.parse(String(init?.body))).jql).toBe(
        'updated >= -30m ORDER BY updated ASC',
      );
      expect(read.mentions.map(({ externalId }) => externalId)).toEqual([
        'example.atlassian.net/comment/41',
      ]);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraMentionReader failures with $kind',
  ({ login }) => {
    it('refuses credentials Jira refuses and reports a rate limit with when to read again', async () => {
      const refused = MentionJira.replying(new Response('{}', { status: 401 }));
      await expect(
        MentionJira.read(refused, { ...query, ...login }),
      ).rejects.toBeInstanceOf(JiraAccessRefusedError);

      const limited = MentionJira.replying(
        new Response('{}', { status: 429, headers: { 'retry-after': '120' } }),
      );
      await expect(
        MentionJira.read(limited, { ...query, ...login }),
      ).rejects.toMatchObject({
        name: 'TrackerRateLimitedError',
        resetAt: new Date(now.getTime() + 120_000),
      });
    });
  },
);
