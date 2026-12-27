import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1', 'PVT_2'],
};

const personalQuery: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
  projectIds: ['PVT_1'],
};

const github = TrackerGithub.withEpics([
  TrackerNodes.epicItem({
    number: 10,
    tickets: [
      TrackerNodes.ticket({
        number: 13,
        labels: ['P2', 'P1'],
        updatedAt: '2026-11-25T08:00:00Z',
        assignees: ['grace', 'ada'],
        blockedBy: ['I_11', null, 'I_99'],
      }),
      TrackerNodes.ticket({
        number: 11,
        state: 'CLOSED',
        comment: '2026-11-23T10:00:00Z',
        mergedAt: '2026-11-21T09:00:00Z',
      }),
    ],
  }),
]);

describe('GithubTrackerRecords tickets', () => {
  it('keeps sub-issue order as each ticket’s position, with the highest label priority', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toEqual([
      expect.objectContaining({
        externalId: 'I_13',
        epicId: 'I_10',
        position: 0,
        priority: 'P1',
        state: 'open',
      }),
      expect.objectContaining({
        externalId: 'I_11',
        position: 1,
        priority: null,
        state: 'closed',
      }),
    ]);
  });

  it('keeps who each ticket is assigned to, none when unassigned', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets.map(({ assignees }) => assignees)).toEqual([
      ['grace', 'ada'],
      [],
    ]);
  });

  it('keeps the issues that block each ticket, leaving out one GitHub hides', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets.map(({ blockedByIds }) => blockedByIds)).toEqual([
      ['I_11', 'I_99'],
      [],
    ]);
  });

  it('dates an epic by its most recently changed ticket', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.epics[0]?.lastActivityAt).toBe('2026-11-25T08:00:00Z');
    expect(snapshot.initiatives[0]?.lastActivityAt).toBe(
      '2026-11-25T08:00:00Z',
    );
  });
});

describe('GithubTrackerRecords activity', () => {
  it('reports the closing, the newest merged pull request and the last comment on each ticket', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.activity).toEqual([
      {
        ticketId: 'I_11',
        kind: 'ticket_closed',
        occurredAt: '2026-11-21T10:00:00Z',
        actor: null,
        url: 'https://github.com/acme/app/issues/11',
      },
      {
        ticketId: 'I_11',
        kind: 'pull_request_merged',
        occurredAt: '2026-11-21T09:00:00Z',
        actor: 'ada',
        url: 'https://github.com/acme/app/pull/91',
      },
      {
        ticketId: 'I_11',
        kind: 'commented',
        occurredAt: '2026-11-23T10:00:00Z',
        actor: 'grace',
        url: 'https://github.com/acme/app/issues/11#comment',
      },
    ]);
  });
});

describe('GithubTrackerRecords stages', () => {
  it('reads an epic’s stage from its Project Status option and a ticket’s from its own item in that Project', async () => {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({
        number: 10,
        status: 'In review',
        tickets: [
          TrackerNodes.ticket({
            number: 11,
            projectStatus: { projectNumber: 1, name: 'In progress' },
          }),
          TrackerNodes.ticket({
            number: 12,
            projectStatus: { projectNumber: 1, name: 'Ready for QA' },
          }),
          TrackerNodes.ticket({ number: 13 }),
        ],
      }),
    ])
      .tracker()
      .read(query);

    expect(
      snapshot.epics.map(({ statusName, stage }) => [statusName, stage]),
    ).toEqual([['In review', 'review']]);
    expect(
      snapshot.tickets.map(({ statusName, stage }) => [statusName, stage]),
    ).toEqual([
      ['In progress', 'doing'],
      ['Ready for QA', 'verification'],
      ['Open', 'todo'],
    ]);
  });
});

describe('GithubTrackerRecords closed issue stages', () => {
  it('maps closed issues to Done, or to Won’t do when closed as not planned or a duplicate', async () => {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({
        number: 10,
        tickets: [
          TrackerNodes.ticket({ number: 11, state: 'CLOSED' }),
          TrackerNodes.ticket({
            number: 12,
            state: 'CLOSED',
            stateReason: 'NOT_PLANNED',
          }),
          TrackerNodes.ticket({
            number: 13,
            state: 'CLOSED',
            stateReason: 'DUPLICATE',
          }),
          TrackerNodes.ticket({
            number: 14,
            state: 'CLOSED',
            projectStatus: { projectNumber: 1, name: 'In review' },
          }),
        ],
      }),
    ])
      .tracker()
      .read(query);

    expect(
      snapshot.tickets.map(({ statusName, stage }) => [statusName, stage]),
    ).toEqual([
      ['Done', 'done'],
      ['Not planned', 'wont_do'],
      ['Duplicate', 'wont_do'],
      ['Done', 'done'],
    ]);
  });
});

describe('GithubTrackerRecords initiative descriptions', () => {
  it('prefers a Project’s readme, then its short description, and gives it no engineer', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(
      snapshot.initiatives.map(({ description, engineer }) => ({
        description,
        engineer,
      })),
    ).toEqual([
      { description: 'The readme', engineer: null },
      { description: 'Only short', engineer: null },
    ]);
  });
});

describe('GithubTrackerRecords blank readmes', () => {
  it('falls back to the short description when the readme is only whitespace', async () => {
    const snapshot = await TrackerGithub.withProjectTexts({
      readme: '   ',
      shortDescription: 'The short one',
    })
      .tracker()
      .read(query);

    expect(snapshot.initiatives.map(({ description }) => description)).toEqual([
      'The short one',
    ]);
  });
});

describe('GithubTrackerRecords epic descriptions and engineers', () => {
  it('uses the first assignee, falling back to the login without a name and to no avatar for a bad URL', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(
      snapshot.epics.find(({ externalId }) => externalId === 'I_20'),
    ).toMatchObject({
      engineer: {
        name: 'grace',
        avatarUrl: null,
        source: 'github-assignee',
        inherited: false,
      },
    });
  });

  it('has no engineer for an epic without assignees', async () => {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 5 }),
    ])
      .tracker()
      .read(query);

    expect(snapshot.epics[0]).toMatchObject({
      description: null,
      engineer: null,
    });
  });

  it('truncates a description at 20,000 characters', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    const epic = snapshot.epics.find(({ externalId }) => externalId === 'I_20');
    expect(epic?.description).toBe('x'.repeat(20000));
  });

  it('drops a surrogate pair that the limit would cut in half', async () => {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 5, body: `${'x'.repeat(19999)}😀` }),
    ])
      .tracker()
      .read(query);

    expect(snapshot.epics[0]?.description).toBe('x'.repeat(19999));
  });
});

describe('GithubTrackerRecords personal-token epics', () => {
  it('reads the body and assignee on the personal-token path', async () => {
    const snapshot = await TrackerGithub.personal()
      .tracker()
      .read(personalQuery);

    expect(snapshot.epics[0]).toMatchObject({
      description: 'Personal body',
      engineer: { name: 'Ada Lovelace', source: 'github-assignee' },
    });
  });

  it.each(['', '  \n\t '])(
    'reads a blank issue body (%j) as no description on both paths',
    async (body) => {
      const projects = await TrackerGithub.withEpics([
        TrackerNodes.epicItem({ number: 5, body }),
      ])
        .tracker()
        .read(query);
      const personal = await TrackerGithub.personal({ body })
        .tracker()
        .read(personalQuery);

      expect(projects.epics[0]?.description).toBeNull();
      expect(personal.epics[0]?.description).toBeNull();
    },
  );
});
