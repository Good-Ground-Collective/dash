import {
  TrackerAccountUnsupportedError,
  type TrackerQuery,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  mappedFields,
  TrackerFieldNodes,
} from '#src/__tests__/support/tracker-field-nodes/tracker-field-nodes.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
  projectIds: ['PVT_1'],
  fieldMapping: { acme: mappedFields },
};

describe('PersonalGithubTicketFields', () => {
  it('reads the mapped values with the person’s token, page by page until every ticket is met', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectTicketFields',
      reply: ({ variables }) =>
        variables['after'] === null
          ? TrackerFieldNodes.itemsPage({ id: 'I_12', endCursor: 'next' })
          : TrackerFieldNodes.itemsPage({ id: 'I_11', endCursor: 'more' }),
    });

    const snapshot = await github.tracker().read(query);

    expect(
      github
        .callsTo('DashProjectTicketFields')
        .map(({ authorization }) => authorization),
    ).toEqual([
      'token ghp_fake_projects_token',
      'token ghp_fake_projects_token',
    ]);
    expect(github.callsTo('DashMappedTicketDetails')).toEqual([]);
    expect(snapshot.tickets).toEqual([
      expect.objectContaining({
        externalId: 'I_12',
        priority: null,
        priorityRaw: 'Sev 1',
        dueDate: '2026-12-31',
      }),
      expect.objectContaining({ externalId: 'I_11', priorityRaw: 'Sev 1' }),
    ]);
    expect(snapshot.truncated).toBe(false);
  });

  it('applies the user’s own mapping to a Project at a /users/ address', async () => {
    const github = TrackerGithub.personal()
      .on({
        operation: 'DashProjectsById',
        reply: () =>
          TrackerNodes.projects({
            nodes: [
              TrackerNodes.project({
                number: 1,
                url: 'https://github.com/users/ada/projects/1',
              }),
            ],
          }),
      })
      .on({
        operation: 'DashProjectTicketFields',
        reply: () =>
          TrackerFieldNodes.itemsPage({ id: 'I_12', endCursor: null }),
      });

    const snapshot = await github
      .tracker()
      .read({ ...query, fieldMapping: { ada: mappedFields } });

    expect(snapshot.tickets[0]).toMatchObject({
      externalId: 'I_12',
      priorityRaw: 'Sev 1',
      dueDate: '2026-12-31',
    });
  });
});

describe('PersonalGithubTicketFields where GitHub can’t find something', () => {
  it('keeps the label priority and takes the date where the Project lacks the priority field', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectTicketFields',
      reply: () =>
        TrackerFieldNodes.itemsPage({
          id: 'I_12',
          endCursor: null,
          hasPriorityField: false,
        }),
    });

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets[0]).toMatchObject({
      externalId: 'I_12',
      priority: 'P1',
      dueDate: '2026-12-31',
    });
    expect(snapshot.tickets[0]).not.toHaveProperty('priorityRaw');
  });

  it.each([
    { missing: 'the Project', path: ['node'] },
    { missing: 'something under its items', path: ['node', 'items'] },
  ])('fails the read when GitHub cannot find $missing', async ({ path }) => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectTicketFields',
      reply: () => ({
        data: { rateLimit: TrackerNodes.rateLimit(), node: null },
        errors: [{ type: 'NOT_FOUND', path, message: 'Could not resolve' }],
      }),
    });

    await expect(github.tracker().read(query)).rejects.toThrow(
      'Could not resolve',
    );
  });
});

describe('PersonalGithubTicketFields limits', () => {
  it('stops after ten pages, leaving an unmet ticket its label priority', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectTicketFields',
      reply: () =>
        TrackerFieldNodes.itemsPage({ id: 'I_11', endCursor: 'next' }),
    });

    const snapshot = await github.tracker().read(query);

    expect(github.callsTo('DashProjectTicketFields')).toHaveLength(10);
    expect(snapshot.truncated).toBe(false);
    expect(snapshot.tickets[0]).toMatchObject({
      externalId: 'I_12',
      priority: 'P1',
      dueDate: null,
    });
    expect(snapshot.tickets[0]).not.toHaveProperty('priorityRaw');
  });

  it('asks nothing more of the token when nothing is mapped', async () => {
    const github = TrackerGithub.personal();

    await github.tracker().read({ ...query, fieldMapping: {} });

    expect(github.callsTo('DashProjectTicketFields')).toEqual([]);
  });

  it('refuses a mapped personal account without a token, so the read records why', async () => {
    const { projectsToken: _token, ...withoutToken } = query;

    await expect(
      TrackerGithub.personal().tracker().read(withoutToken),
    ).rejects.toThrow(TrackerAccountUnsupportedError);
  });
});
