import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
};

const personalQuery: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
};

describe('GithubTaskTracker initiative descriptions', () => {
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

  it('reads the body and assignee on the personal-token path', async () => {
    const snapshot = await TrackerGithub.personal()
      .tracker()
      .read(personalQuery);

    expect(snapshot.epics[0]).toMatchObject({
      description: 'Personal body',
      engineer: { name: 'Ada Lovelace', source: 'github-assignee' },
    });
  });

  it.each([false, true])(
    'keeps an epic’s body and assignee when a later Project lists it without them (reversed %s)',
    async (reversed) => {
      const snapshot = await TrackerGithub.organisation({ reversed })
        .tracker()
        .read(query);

      expect(
        snapshot.epics.find(({ externalId }) => externalId === 'I_20'),
      ).toMatchObject({ engineer: { name: 'grace' } });
      expect(
        snapshot.epics.find(({ externalId }) => externalId === 'I_20')
          ?.description,
      ).toHaveLength(20000);
    },
  );
});
