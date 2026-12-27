import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1'],
};

const github = TrackerGithub.withEpics([
  TrackerNodes.epicItem({
    number: 10,
    status: 'In review',
    labels: ['epic', 'status:in-progress'],
    repositoryOwner: 'Acme',
    tickets: [
      TrackerNodes.ticket({
        number: 11,
        labels: ['status:in-review', 'Bug', 'P1'],
        repositoryOwner: 'Other-Org',
        projectStatus: { projectNumber: 1, name: 'Ready for QA' },
      }),
      TrackerNodes.ticket({ number: 12 }),
    ],
  }),
]);

describe('GithubTrackerRecords mapping inputs', () => {
  it('keeps every label name and the raw Project Status of epics and tickets', async () => {
    const snapshot = await github.tracker().read(query);

    expect(
      [...snapshot.epics, ...snapshot.tickets].map(
        ({ labels, projectStatus }) => [labels, projectStatus],
      ),
    ).toEqual([
      [['epic', 'status:in-progress'], 'In review'],
      [['status:in-review', 'Bug', 'P1'], 'Ready for QA'],
      [[], null],
    ]);
  });

  it('scopes an issue to its repository’s owner, even one from another org inside the Project', async () => {
    const snapshot = await github.tracker().read(query);

    expect(
      [...snapshot.epics, ...snapshot.tickets].map(({ scopeKey }) => scopeKey),
    ).toEqual(['github:acme', 'github:other-org', 'github:acme']);
  });

  it('gives a Project no scope', async () => {
    const snapshot = await github.tracker().read(query);

    expect(snapshot.initiatives.map(({ scopeKey }) => scopeKey)).toEqual([
      null,
    ]);
  });
});
