import {
  SiteCredentialsRejectedError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import { FakeJira } from '#src/__tests__/support/fake-jira.ts';
import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { JiraFollowableWorkSearch } from '#src/services/jira-followable-work/jira-followable-work-search.ts';

let jira: FakeJira | undefined;

const site = 'example.atlassian.net';

class Fixture {
  static async started(): Promise<FakeJira> {
    jira = new FakeJira({ issues: [] });
    await jira.start();
    return jira;
  }

  static wire(props: { id: number; key: string; type: string }) {
    return {
      id: String(props.id),
      key: props.key,
      fields: {
        summary: `Work ${props.key}`,
        issuetype: { name: props.type },
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        updated: '2026-11-01T08:00:00.000+0000',
      },
    };
  }
}

afterEach(async () => {
  await jira?.stop();
  jira = undefined;
});

describe.each(jiraLogins)(
  'JiraFollowableWorkSearch with $kind',
  ({ login }) => {
    it('answers ideas and epics with their key, summary and kind, from one small page', async () => {
      const fake = await Fixture.started();
      fake.reply = {
        status: 200,
        body: JSON.stringify({
          issues: [
            Fixture.wire({ id: 1, key: 'NOVA-1', type: 'Idea' }),
            Fixture.wire({ id: 2, key: 'ACME-7', type: 'Epic' }),
          ],
          isLast: false,
          nextPageToken: 'more',
        }),
      };

      const found = await new JiraFollowableWorkSearch({
        fetch: fake.fetch(),
      }).find({ site, ...login, text: 'work' });

      expect(found).toEqual([
        { key: 'NOVA-1', summary: 'Work NOVA-1', kind: 'idea' },
        { key: 'ACME-7', summary: 'Work ACME-7', kind: 'epic' },
      ]);
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]?.body.maxResults).toBe(20);
      expect(fake.jqls()).toEqual([
        'issuetype in (Idea, Epic) AND summary ~ "work*" ORDER BY updated DESC',
      ]);
    });

    it('never answers more than 50 matches', async () => {
      const fake = await Fixture.started();
      fake.reply = {
        status: 200,
        body: JSON.stringify({
          issues: Array.from({ length: 80 }, (_, index) =>
            Fixture.wire({
              id: index + 1,
              key: `ACME-${String(index + 1)}`,
              type: 'Epic',
            }),
          ),
          isLast: true,
        }),
      };

      const found = await new JiraFollowableWorkSearch({
        fetch: fake.fetch(),
      }).find({ site, ...login, text: 'acme' });

      expect(found).toHaveLength(50);
    });
  },
);

describe.each(jiraLogins)(
  'JiraFollowableWorkSearch failures with $kind',
  ({ login }) => {
    it('reads a refusal as rejected credentials and any other failure as the site not answering', async () => {
      const fake = await Fixture.started();
      const search = new JiraFollowableWorkSearch({ fetch: fake.fetch() });

      fake.reply = { status: 401 };
      await expect(
        search.find({ site, ...login, text: 'work' }),
      ).rejects.toBeInstanceOf(SiteCredentialsRejectedError);

      fake.reply = { status: 500 };
      await expect(
        search.find({ site, ...login, text: 'work' }),
      ).rejects.toBeInstanceOf(SiteUnavailableError);

      fake.reply = { status: 429, headers: { 'retry-after': '30' } };
      await expect(
        search.find({ site, ...login, text: 'work' }),
      ).rejects.toBeInstanceOf(SiteUnavailableError);
    });
  },
);

describe.each(jiraLogins)(
  'JiraFollowableWorkSearch on a site without the Idea type with $kind',
  ({ login }) => {
    it('searches the epics alone when Jira says the Idea type does not exist', async () => {
      const fake = await Fixture.started();
      fake.replyTo = (jql) =>
        jql.includes('Idea')
          ? {
              status: 400,
              body: JSON.stringify({
                errorMessages: [
                  "The value 'Idea' does not exist for the field 'issuetype'.",
                ],
                errors: {},
              }),
            }
          : {
              status: 200,
              body: JSON.stringify({
                issues: [Fixture.wire({ id: 2, key: 'ACME-7', type: 'Epic' })],
                isLast: true,
              }),
            };

      const found = await new JiraFollowableWorkSearch({
        fetch: fake.fetch(),
      }).find({ site, ...login, text: 'work' });

      expect(found).toEqual([
        { key: 'ACME-7', summary: 'Work ACME-7', kind: 'epic' },
      ]);
      expect(fake.jqls()).toEqual([
        'issuetype in (Idea, Epic) AND summary ~ "work*" ORDER BY updated DESC',
        'issuetype = Epic AND summary ~ "work*" ORDER BY updated DESC',
      ]);
    });

    it('still reads any other 400 on a summary search as the site not answering', async () => {
      const fake = await Fixture.started();
      fake.reply = {
        status: 400,
        body: JSON.stringify({ errorMessages: ['Bad JQL'], errors: {} }),
      };

      await expect(
        new JiraFollowableWorkSearch({ fetch: fake.fetch() }).find({
          site,
          ...login,
          text: 'work',
        }),
      ).rejects.toBeInstanceOf(SiteUnavailableError);
      expect(fake.requests).toHaveLength(1);
    });
  },
);

describe.each(jiraLogins)(
  'JiraFollowableWorkSearch for a key with $kind',
  ({ login }) => {
    it('finds nothing for a key Jira does not know, rather than failing', async () => {
      const fake = await Fixture.started();
      fake.replyTo = (jql) =>
        jql.includes('key = NOVA-9')
          ? {
              status: 400,
              body: JSON.stringify({
                errorMessages: [
                  "An issue with key 'NOVA-9' does not exist for field 'key'.",
                ],
                errors: {},
              }),
            }
          : undefined;

      const found = await new JiraFollowableWorkSearch({
        fetch: fake.fetch(),
      }).find({ site, ...login, text: 'nova-9' });

      expect(found).toEqual([]);
    });
  },
);
