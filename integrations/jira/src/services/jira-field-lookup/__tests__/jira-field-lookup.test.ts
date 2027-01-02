import {
  BatchedWork,
  TrackerAccessRefusedError,
  TrackerRateLimitedError,
  TrackerScopeNotFoundError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { RecordedJiraSite } from '#src/__tests__/support/recorded-jira-site.ts';
import { roadmap, TrackerJira } from '#src/__tests__/support/tracker-jira.ts';
import {
  JiraAccessRefusedError,
  JiraResponseUnreadableError,
} from '#src/errors.ts';

let jira: TrackerJira | undefined;

afterEach(async () => {
  await jira?.stop();
  jira = undefined;
});

describe.each(jiraLogins)(
  'HttpJiraFieldLookup names with $kind',
  ({ login }) => {
    it('finds the idea and epic engineer fields by name', async () => {
      jira = await TrackerJira.start(roadmap, [
        { id: 'customfield_1', name: 'Engineer', custom: true },
        { id: 'customfield_2', name: 'Assigned Engineer', custom: true },
      ]);

      await expect(jira.fieldLookup(login).engineerFields()).resolves.toEqual({
        idea: 'customfield_1',
        epic: 'customfield_2',
      });
    });

    it.each([
      [
        'two fields share the name',
        [
          { id: 'customfield_1', name: 'Engineer', custom: true },
          { id: 'customfield_3', name: 'Engineer', custom: true },
        ],
      ],
      ['no field has the name', []],
      [
        'the field is not custom',
        [{ id: 'customfield_1', name: 'Engineer', custom: false }],
      ],
    ])('has no id when %s', async (_, listed) => {
      jira = await TrackerJira.start(roadmap, listed);

      await expect(jira.fieldLookup(login).engineerFields()).resolves.toEqual({
        idea: undefined,
        epic: undefined,
      });
    });

    it('matches names case-insensitively', async () => {
      jira = await TrackerJira.start(roadmap, [
        { id: 'customfield_1', name: 'engineer', custom: true },
      ]);

      await expect(
        jira.fieldLookup(login).engineerFields(),
      ).resolves.toMatchObject({
        idea: 'customfield_1',
      });
    });

    it('is asked once per read', async () => {
      jira = await TrackerJira.start(roadmap, [
        { id: 'customfield_1', name: 'Engineer', custom: true },
      ]);

      await jira.tracker(['IDEA-1'], undefined, login).read();

      expect(jira.jira.fieldRequests).toBe(1);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraFieldLookup failures with $kind',
  ({ login }) => {
    it.each([401, 403])(
      'maps a %i to JiraAccessRefusedError',
      async (status) => {
        jira = await TrackerJira.start(roadmap);
        jira.jira.fieldReply = { status };

        await expect(
          jira.fieldLookup(login).engineerFields(),
        ).rejects.toMatchObject({
          name: JiraAccessRefusedError.name,
          status,
        });
      },
    );

    it('maps a 429 to TrackerRateLimitedError', async () => {
      jira = await TrackerJira.start(roadmap);
      jira.jira.fieldReply = { status: 429 };

      await expect(
        jira.fieldLookup(login).engineerFields(),
      ).rejects.toBeInstanceOf(TrackerRateLimitedError);
    });

    it('maps a body that is not JSON to JiraResponseUnreadableError', async () => {
      jira = await TrackerJira.start(roadmap);
      jira.jira.fieldReply = { status: 200, body: 'not json' };

      await expect(
        jira.fieldLookup(login).engineerFields(),
      ).rejects.toMatchObject({
        name: JiraResponseUnreadableError.name,
      });
    });
  },
);

const priorityField = {
  id: 'priority',
  name: 'Priority',
  kind: 'choice',
  options: ['Highest', 'High', 'Medium'],
};
const dueDate = { id: 'duedate', name: 'Due date', kind: 'date', options: [] };

describe.each(jiraLogins)(
  'HttpJiraFieldLookup mappable fields with $kind',
  ({ login }) => {
    it('lists Priority, select fields with their global options, Due date and custom dates', async () => {
      const site = new RecordedJiraSite();

      const fields = await site.lookup(login).mappableFields();

      expect(fields).toEqual([
        priorityField,
        {
          id: 'customfield_10',
          name: 'Severity',
          kind: 'choice',
          options: ['Sev 1', 'Sev 2'],
        },
        {
          id: 'customfield_11',
          name: 'Frontend rank',
          kind: 'choice',
          options: ['Top'],
        },
        {
          id: 'customfield_30',
          name: 'Team urgency',
          kind: 'choice',
          options: ['Now'],
        },
        dueDate,
        {
          id: 'customfield_20',
          name: 'Launch date',
          kind: 'date',
          options: [],
        },
      ]);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraFieldLookup mappable fields of a space with $kind',
  ({ login }) => {
    it('keeps only what applies to a space, with the space’s own options', async () => {
      const site = new RecordedJiraSite();

      const fields = await site
        .lookup(login)
        .mappableFields({ spaceKey: 'NBND' });

      expect(fields).toEqual([
        priorityField,
        {
          id: 'customfield_10',
          name: 'Severity',
          kind: 'choice',
          options: ['Blocker'],
        },
        dueDate,
        {
          id: 'customfield_20',
          name: 'Launch date',
          kind: 'date',
          options: [],
        },
      ]);
      expect(site.requested).not.toContain(
        '/field/customfield_11/context/100/option?startAt=0',
      );
    });

    it('fails for a space the site doesn’t have', async () => {
      const site = new RecordedJiraSite();

      await expect(
        site.lookup(login).mappableFields({ spaceKey: 'NOPE' }),
      ).rejects.toBeInstanceOf(TrackerScopeNotFoundError);
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraFieldLookup mappable fields on a site with many with $kind',
  ({ login }) => {
    it('keeps the site’s field order however soon each context answers', async () => {
      const site = new RecordedJiraSite({ selectFields: 12 });

      const fields = await site.lookup(login).mappableFields();

      expect(fields.map(({ id, options }) => [id, options])).toEqual(
        Array.from({ length: 12 }, (_, index) => {
          const id = `customfield_bulk_${String(index)}`;
          return [id, [`${id} option`]];
        }),
      );
    });
  },
);

describe.each(jiraLogins)(
  'HttpJiraFieldLookup mappable fields without context access with $kind',
  ({ login }) => {
    it('keeps every field, without options, when Jira won’t show contexts to the person', async () => {
      const site = new RecordedJiraSite({ contextStatus: 403 });

      const fields = await site
        .lookup(login)
        .mappableFields({ spaceKey: 'NBND' });

      expect(fields.map(({ name, options }) => [name, options.length])).toEqual(
        [
          ['Priority', 3],
          ['Severity', 0],
          ['Frontend rank', 0],
          ['Due date', 0],
          ['Launch date', 0],
        ],
      );
    });

    it('sends no further batch of context requests once Jira refuses one', async () => {
      const site = new RecordedJiraSite({
        contextStatus: 403,
        selectFields: 12,
      });

      await site.lookup(login).mappableFields();

      expect(
        site.requested.filter((path) => path.includes('/context/')),
      ).toHaveLength(BatchedWork.CONCURRENCY);
    });

    it('fails as refused access when the token is refused', async () => {
      const site = new RecordedJiraSite({ contextStatus: 401 });

      await expect(site.lookup(login).mappableFields()).rejects.toBeInstanceOf(
        TrackerAccessRefusedError,
      );
    });
  },
);
