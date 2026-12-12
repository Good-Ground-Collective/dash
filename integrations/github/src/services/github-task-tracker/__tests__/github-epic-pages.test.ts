import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
};

const personalQuery: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
};

describe('GithubTaskTracker epic descriptions and engineers', () => {
  it('asks for the body, first assignees, readme and short description in every query', async () => {
    const organisation = TrackerGithub.organisation();
    const personal = TrackerGithub.personal();

    await organisation.tracker().read(query);
    await personal.tracker().read(personalQuery);

    const epicQueries = [
      ...organisation.callsTo('DashProjectEpics'),
      ...personal.callsTo('DashProjectIssues'),
    ];
    expect(epicQueries).not.toEqual([]);
    for (const text of [
      githubTrackerQueries.epics,
      githubTrackerQueries.projectIssues,
    ]) {
      expect(text).toContain(
        'assignees(first: 5) { nodes { login name avatarUrl(size: 48) } }',
      );
      expect(text).toMatch(/\bbody\b/u);
    }
    for (const text of [
      githubTrackerQueries.projects,
      githubTrackerQueries.userProjects,
      githubTrackerQueries.projectsById,
    ]) {
      expect(text).toContain('shortDescription readme');
    }
  });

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
});
