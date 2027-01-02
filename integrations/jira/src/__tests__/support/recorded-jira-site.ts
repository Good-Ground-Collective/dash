import type { SiteLogin } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { HttpJiraFieldLookup } from '#src/services/jira-field-lookup/jira-field-lookup.ts';

/**
 * Answers as a site with two spaces did. NBND (id 10000) has its own context for Severity, and
 * Frontend rank and the team-managed Team urgency belong to another space.
 */
const recorded = new Map<string, object>(
  Object.entries({
    '/field': [
      {
        id: 'priority',
        name: 'Priority',
        custom: false,
        schema: { type: 'priority', system: 'priority' },
      },
      {
        id: 'duedate',
        name: 'Due date',
        custom: false,
        schema: { type: 'date', system: 'duedate' },
      },
      { id: 'summary', name: 'Summary', schema: { type: 'string' } },
      {
        id: 'customfield_10',
        name: 'Severity',
        custom: true,
        schema: { type: 'option' },
      },
      {
        id: 'customfield_11',
        name: 'Frontend rank',
        custom: true,
        schema: { type: 'option' },
      },
      {
        id: 'customfield_20',
        name: 'Launch date',
        custom: true,
        schema: { type: 'date' },
      },
      {
        id: 'customfield_21',
        name: 'Started at',
        custom: true,
        schema: { type: 'datetime' },
      },
      {
        id: 'customfield_30',
        name: 'Team urgency',
        custom: true,
        schema: { type: 'option' },
        scope: { type: 'PROJECT', project: { id: '10001' } },
      },
    ],
    '/project/NBND': { id: '10000', key: 'NBND' },
    '/priority/search?startAt=0': {
      values: [{ name: 'Highest' }, { name: 'High' }],
      isLast: false,
    },
    '/priority/search?startAt=2': {
      values: [{ name: 'Medium' }],
      isLast: true,
    },
    '/field/customfield_10/context/projectmapping?startAt=0': {
      values: [
        { contextId: '1', isGlobalContext: true },
        { contextId: '2', projectId: '10000' },
      ],
      isLast: true,
    },
    '/field/customfield_10/context/1/option?startAt=0': {
      values: [
        { id: '1', value: 'Sev 1' },
        { id: '2', value: 'Sev 2' },
        { id: '3', value: 'Retired', disabled: true },
      ],
      isLast: true,
    },
    '/field/customfield_10/context/2/option?startAt=0': {
      values: [{ id: '4', value: 'Blocker' }],
      isLast: true,
    },
    '/field/customfield_11/context/projectmapping?startAt=0': {
      values: [{ contextId: '100', projectId: '10001' }],
      isLast: true,
    },
    '/field/customfield_11/context/100/option?startAt=0': {
      values: [{ id: '5', value: 'Top' }],
      isLast: true,
    },
    '/field/customfield_20/context/projectmapping?startAt=0': {
      values: [{ contextId: '200', isGlobalContext: true }],
      isLast: true,
    },
    '/field/customfield_30/context/projectmapping?startAt=0': {
      values: [{ contextId: '300', projectId: '10001' }],
      isLast: true,
    },
    '/field/customfield_30/context/300/option?startAt=0': {
      values: [{ id: '6', value: 'Now' }],
      isLast: true,
    },
  }),
);

const recordedJiraSitePropsSchema = z.object({
  contextStatus: z
    .int()
    .optional()
    .describe('Answers every context request with this status instead.'),
  selectFields: z
    .int()
    .positive()
    .optional()
    .describe(
      'Lists this many select fields and no others, each with one option, answering later fields sooner.',
    ),
});

export class RecordedJiraSite {
  readonly requested: string[] = [];
  private readonly contextStatus: number | undefined;
  private readonly answers: ReadonlyMap<string, object>;
  private readonly selectFields: number;

  constructor(props: z.input<typeof recordedJiraSitePropsSchema> = {}) {
    const valid = recordedJiraSitePropsSchema.parse(props);
    this.contextStatus = valid.contextStatus;
    this.selectFields = valid.selectFields ?? 0;
    this.answers =
      valid.selectFields === undefined
        ? recorded
        : RecordedJiraSite.withSelectFields(valid.selectFields);
  }

  fetch(): typeof fetch {
    return async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const path = `${url.pathname.replace(/^.*\/rest\/api\/3/u, '')}${url.search}`;
      this.requested.push(path);

      await this.delayed(path);

      if (this.contextStatus !== undefined && path.includes('/context/')) {
        return Response.json({}, { status: this.contextStatus });
      }
      const body = this.answers.get(path);
      return body === undefined
        ? Response.json({ errorMessages: ['Not found'] }, { status: 404 })
        : Response.json(body);
    };
  }

  lookup(login: SiteLogin = jiraLogins[0].login): HttpJiraFieldLookup {
    return new HttpJiraFieldLookup({
      site: 'example.atlassian.net',
      ...login,
      fetch: this.fetch(),
    });
  }

  private async delayed(path: string): Promise<void> {
    const index = /customfield_bulk_(?<index>\d+)/u.exec(path)?.groups?.[
      'index'
    ];
    if (index === undefined) {
      return;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, this.selectFields - Number(index));
    });
  }

  private static withSelectFields(count: number): Map<string, object> {
    const ids = Array.from(
      { length: count },
      (_, index) => `customfield_bulk_${String(index)}`,
    );
    const answers = new Map(recorded);
    answers.set(
      '/field',
      ids.map((id) => ({
        id,
        name: id,
        custom: true,
        schema: { type: 'option' },
      })),
    );
    for (const id of ids) {
      answers.set(`/field/${id}/context/projectmapping?startAt=0`, {
        values: [{ contextId: '1', isGlobalContext: true }],
      });
      answers.set(`/field/${id}/context/1/option?startAt=0`, {
        values: [{ value: `${id} option` }],
      });
    }
    return answers;
  }
}
