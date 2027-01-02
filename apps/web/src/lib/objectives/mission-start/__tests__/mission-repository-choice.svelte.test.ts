import { describe, expect, it } from 'vitest';
import { MissionRepositoryChoiceSvelte } from '#lib/objectives/mission-start/mission-repository-choice.svelte.ts';

const unnamed = {
  helps: false,
  available: false,
  repository: null,
  suggestedRepositories: ['orchard/sync'],
};

class Choices {
  static listed(): MissionRepositoryChoiceSvelte {
    return new MissionRepositoryChoiceSvelte({
      repositories: [{ fullName: 'orchard/app', defaultBranch: 'trunk' }],
      baseBranch: 'develop',
    });
  }
}

describe('MissionRepositoryChoiceSvelte.decidePickNeeded', () => {
  it('asks for a pick where the objective has no repository, helpful or not', () => {
    const choice = Choices.listed();

    choice.decidePickNeeded(unnamed);

    expect(choice.suggested).toEqual(['orchard/sync']);
    expect(choice.missing).toBe(true);
  });

  it.each([
    {
      title: 'an objective with its own repository',
      preparation: { ...unnamed, repository: 'orchard/sync' },
    },
    {
      title: 'an answer that says only whether it would help',
      preparation: { helps: true },
    },
    { title: 'an answer that says nothing of it', preparation: undefined },
  ])('asks for none for $title', ({ preparation }) => {
    const choice = Choices.listed();

    choice.decidePickNeeded(preparation);

    expect(choice.suggested).toBeNull();
    expect(choice.missing).toBe(false);
  });
});

describe('MissionRepositoryChoiceSvelte.pick', () => {
  it.each([
    { title: 'a listed repository', picks: ['orchard/app'], branch: 'trunk' },
    { title: 'an unlisted one', picks: ['orchard/other'], branch: 'main' },
    { title: 'a cleared pick', picks: ['orchard/app', ''], branch: 'develop' },
    {
      title: 'the same repository again',
      picks: ['orchard/app', 'orchard/app'],
      branch: null,
    },
  ])('answers $branch for $title', ({ picks, branch }) => {
    const choice = Choices.listed();

    const answers = picks.map((repository) => choice.pick(repository));

    expect(answers.at(-1)).toBe(branch);
  });
});
