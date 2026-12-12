import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
  type TrackerQuery,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
};

describe('GithubTaskTracker initiatives', () => {
  it('reads an organisation’s Projects, closed ones as closed, with the latest status update’s target date', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(snapshot.initiatives).toEqual([
      {
        provider: 'github',
        externalId: 'PVT_1',
        url: 'https://github.com/orgs/acme/projects/1',
        level: 'initiative',
        description: 'The readme',
        engineer: null,
        title: 'Initiative 1',
        state: 'open',
        statusName: 'Open',
        stage: 'todo',
        priority: null,
        dueDate: '2026-12-31',
        lastActivityAt: '2026-11-20T09:00:00Z',
      },
      expect.objectContaining({
        externalId: 'PVT_2',
        description: 'Only short',
        state: 'closed',
        dueDate: null,
      }),
    ]);
    expect(snapshot.truncated).toBe(false);
  });

  it('reads with an installation token and asks for at most 10 Projects', async () => {
    const github = TrackerGithub.organisation();

    await github.tracker().read(query);

    expect(github.callsTo('DashProjects')).toEqual([
      {
        operation: 'DashProjects',
        variables: { login: 'acme', first: 10 },
        authorization: 'token ghs_installation',
      },
    ]);
  });

  it('refuses a personal account without calling GitHub, because apps can’t read its Projects', async () => {
    const github = new FakeGithubGraphql();

    await expect(
      github
        .tracker()
        .read({ ...query, account: { login: 'ada', kind: 'user' } }),
    ).rejects.toThrow(TrackerAccountUnsupportedError);
    expect(github.tokenRequests).toEqual([]);
  });
});

const personalQuery: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
};

describe('GithubTaskTracker personal account with a Projects token', () => {
  it('lists the Projects and their items with the token and reads the issues with the installation', async () => {
    const github = TrackerGithub.personal();

    await github.tracker().read(personalQuery);

    expect(
      github.calls.map(({ operation, authorization }) => [
        operation,
        authorization,
      ]),
    ).toEqual([
      ['DashUserProjects', 'token ghp_fake_projects_token'],
      ['DashUserProjectItems', 'token ghp_fake_projects_token'],
      ['DashProjectIssues', 'token ghs_installation'],
      ['DashTicketDetails', 'token ghs_installation'],
    ]);
    expect(github.callsTo('DashProjectIssues')[0]?.variables).toEqual({
      ids: ['I_10', 'I_20', 'I_30', 'I_40'],
      tickets: 50,
    });
  });

  it('maps initiatives, epics and tickets exactly like an organisation’s', async () => {
    const snapshot = await TrackerGithub.personal()
      .tracker()
      .read(personalQuery);

    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_1',
    ]);
    expect(snapshot.epics).toEqual([
      expect.objectContaining({
        externalId: 'I_10',
        priority: 'P2',
        dueDate: '2026-12-15',
        initiativeIds: ['PVT_1'],
      }),
      expect.objectContaining({
        externalId: 'I_20',
        priority: 'P3',
        dueDate: '2027-01-31',
      }),
    ]);
    expect(snapshot.tickets.map(({ externalId }) => externalId)).toEqual([
      'I_12',
      'I_11',
    ]);
    expect(snapshot.truncated).toBe(false);
  });
});

describe('GithubTaskTracker personal account items the token or App can’t use', () => {
  it('skips redacted items, pull requests and issues the installation can’t see without failing', async () => {
    const snapshot = await TrackerGithub.personal()
      .tracker()
      .read(personalQuery);

    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      'I_10',
      'I_20',
    ]);
  });

  it('skips the issue lookup for a page with nothing the token can see', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashUserProjectItems',
      reply: () =>
        TrackerNodes.userItems({
          nodes: [TrackerNodes.itemReference({ type: 'REDACTED' })],
        }),
    });

    const snapshot = await github.tracker().read(personalQuery);

    expect(snapshot.epics).toEqual([]);
    expect(github.callsTo('DashProjectIssues')).toEqual([]);
  });

  it('rejects with ProjectsTokenRejectedError when GitHub answers 401 to the token', async () => {
    const github = TrackerGithub.personal().rejectToken(
      'ghp_fake_projects_token',
    );

    await expect(github.tracker().read(personalQuery)).rejects.toThrow(
      ProjectsTokenRejectedError,
    );
    expect(github.callsTo('DashProjectIssues')).toEqual([]);
  });

  it('ignores a token on an organisation and reads it with the installation alone', async () => {
    const github = TrackerGithub.organisation();

    await github.tracker().read({ ...query, projectsToken: 'ghp_unused' });

    expect(
      github.calls.every(
        ({ authorization }) => authorization === 'token ghs_installation',
      ),
    ).toBe(true);
  });
});

describe('GithubTaskTracker epic fields', () => {
  it('takes priority from the Priority option and the due date from Target date', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(snapshot.epics[0]).toEqual({
      provider: 'github',
      externalId: 'I_10',
      url: 'https://github.com/acme/app/issues/10',
      level: 'epic',
      description: 'Epic body',
      engineer: {
        name: 'Ada Lovelace',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1?s=48',
        source: 'github-assignee',
        inherited: false,
      },
      title: 'Issue 10',
      state: 'open',
      statusName: 'Open',
      stage: 'todo',
      priority: 'P2',
      dueDate: '2026-12-15',
      lastActivityAt: '2026-11-20T09:00:00Z',
      initiativeIds: ['PVT_1'],
    });
  });

  it('falls back to a P1–P3 label without a Priority value', async () => {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 20, labels: ['Epic', 'p3'] }),
    ])
      .tracker()
      .read(query);

    expect(snapshot.epics[0]).toMatchObject({ priority: 'P3' });
  });

  it.each([
    {
      order: 'label first',
      reversed: false,
      initiativeIds: ['PVT_1', 'PVT_2'],
    },
    { order: 'field first', reversed: true, initiativeIds: ['PVT_2', 'PVT_1'] },
  ])(
    'lists an epic in two Projects once, with another Project’s Priority over its label and the earliest Target date ($order)',
    async ({ reversed, initiativeIds }) => {
      const snapshot = await TrackerGithub.organisation({ reversed })
        .tracker()
        .read(query);

      expect(
        snapshot.epics.find(({ externalId }) => externalId === 'I_20'),
      ).toMatchObject({ priority: 'P1', dueDate: '2026-12-20', initiativeIds });
    },
  );

  it('keeps only issues labelled epic, skipping drafts and issues the App can’t see', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      'I_10',
      'I_20',
    ]);
  });
});

describe('GithubTaskTracker pagination', () => {
  it('follows epic pages with the cursor, at most two pages of 50 a Project', async () => {
    const github = TrackerGithub.endlessEpics();

    const snapshot = await github.tracker().read(query);

    expect(
      github
        .callsTo('DashProjectEpics')
        .map(({ variables }) => [variables['first'], variables['after']]),
    ).toEqual([
      [50, null],
      [50, '1'],
    ]);
    expect(github.callsTo('DashProjectEpics')[0]?.variables).toMatchObject({
      filter: 'label:epic',
      tickets: 50,
    });
    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      'I_1',
      'I_2',
    ]);
    expect(snapshot.truncated).toBe(true);
  });
});

describe('GithubTaskTracker caps', () => {
  it('says it is truncated when an organisation has more than 10 Projects', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashProjects',
      reply: () => TrackerNodes.projects({ nodes: [], hasNextPage: true }),
    });

    const snapshot = await github.tracker().read(query);

    expect(snapshot).toMatchObject({ initiatives: [], truncated: true });
  });

  it('says it is truncated when an epic has more than 50 sub-issues', async () => {
    const github = TrackerGithub.withEpics([
      TrackerNodes.epicItem({
        number: 10,
        tickets: [TrackerNodes.ticket({ number: 11 })],
        ticketCount: 51,
      }),
    ]);

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toHaveLength(1);
    expect(snapshot.truncated).toBe(true);
  });

  it('reads no epics when the organisation can’t be read', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashProjects',
      reply: () => ({
        data: { rateLimit: TrackerNodes.rateLimit(), organization: null },
      }),
    });

    const snapshot = await github.tracker().read(query);

    expect(snapshot).toMatchObject({
      initiatives: [],
      epics: [],
      tickets: [],
      activity: [],
      truncated: false,
    });
    expect(github.callsTo('DashProjectEpics')).toEqual([]);
  });
});

describe('GithubTaskTracker epic merge across Projects', () => {
  it.each([false, true])(
    'keeps an epic’s body and assignee when a later Project lists it without them (reversed %s)',
    async (reversed) => {
      const snapshot = await TrackerGithub.organisation({ reversed })
        .tracker()
        .read(query);

      const epic = snapshot.epics.find(
        ({ externalId }) => externalId === 'I_20',
      );
      expect(epic?.engineer).toMatchObject({ name: 'grace' });
      expect(epic?.description).toHaveLength(20000);
    },
  );
});
