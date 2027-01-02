import { describe, expect, it } from 'vitest';
import { MissionPreparationOffers } from '#lib/objectives/mission-start/mission-preparation-offers.ts';

const offered = {
  helps: true,
  available: true,
  repository: 'orchard/sync',
  suggestedRepositories: [],
};

describe('MissionPreparationOffers.of', () => {
  it('offers a chat that would help', () => {
    expect(
      MissionPreparationOffers.of({
        provider: 'github',
        preparation: offered,
      }),
    ).toEqual(offered);
  });

  it.each([
    {
      title: 'one that wouldn’t help',
      provider: 'github',
      preparation: { ...offered, helps: false },
    },
    { title: 'Jira work', provider: 'jira', preparation: offered },
    {
      title: 'an answer that says only that it would help',
      provider: 'github',
      preparation: { helps: true },
    },
    {
      title: 'an answer that says nothing of it',
      provider: 'github',
      preparation: undefined,
    },
  ])('offers none for $title', ({ provider, preparation }) => {
    expect(MissionPreparationOffers.of({ provider, preparation })).toBeNull();
  });
});

describe('MissionPreparationOffers.canPrepare', () => {
  const unnamed = { ...offered, repository: null };

  it.each([
    {
      title: 'a checked offer that names its repository',
      offer: offered,
      checked: true,
      repository: '',
      can: true,
    },
    {
      title: 'a picked repository where none is named',
      offer: unnamed,
      checked: true,
      repository: 'orchard/sync',
      can: true,
    },
    {
      title: 'no picked repository where none is named',
      offer: unnamed,
      checked: true,
      repository: '',
      can: false,
    },
    {
      title: 'choices still being checked',
      offer: offered,
      checked: false,
      repository: '',
      can: false,
    },
    {
      title: 'a chat that can’t run',
      offer: { ...offered, available: false },
      checked: true,
      repository: '',
      can: false,
    },
    {
      title: 'no offer',
      offer: null,
      checked: true,
      repository: 'orchard/sync',
      can: false,
    },
  ])('answers $can for $title', ({ offer, checked, repository, can }) => {
    expect(
      MissionPreparationOffers.canPrepare({
        offered: offer,
        checked,
        repository,
      }),
    ).toBe(can);
  });
});
