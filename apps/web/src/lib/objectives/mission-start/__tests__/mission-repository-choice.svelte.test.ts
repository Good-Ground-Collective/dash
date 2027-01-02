import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostDrafts } from '#lib/objectives/mission-start/__tests__/support/host-drafts.ts';
import { RepositoryDrafts } from '#lib/objectives/mission-start/__tests__/support/repository-drafts.ts';
import { MissionRepositoryChoiceSvelte } from '#lib/objectives/mission-start/mission-repository-choice.svelte.ts';

afterEach(() => vi.restoreAllMocks());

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

describe('MissionRepositoryChoiceSvelte.take', () => {
  it('asks for a pick where the objective has no repository, helpful or not', () => {
    const choice = Choices.listed();

    choice.take(unnamed);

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

    choice.take(preparation);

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

describe('MissionStartDraftSvelte with a repository to pick', () => {
  it('takes the base branch from the pick, and keeps a typed one for the same pick', async () => {
    const { draft } = await RepositoryDrafts.unpicked();

    draft.pickRepository('orchard/app');
    expect(draft.baseBranch).toBe('trunk');
    draft.baseBranch = 'release';
    draft.pickRepository('orchard/app');

    expect(draft.baseBranch).toBe('release');
  });

  it('holds Start back until a needed repository is picked and checked', async () => {
    const { draft, starts } = await RepositoryDrafts.unpicked();
    const unpickedKey = draft.readinessKey;

    expect(draft.canStart).toBe(false);
    draft.pickRepository('orchard/app');
    expect(draft.readinessKey).not.toBe(unpickedKey);

    const asked = draft.check();
    starts.answerRepository(1);
    await asked;

    expect(draft.canStart).toBe(true);
  });

  it('withdraws the host agreement', async () => {
    const { draft } = await HostDrafts.confirmed();

    draft.pickRepository('orchard/app');

    expect(draft.hostConfirmed).toBe(false);
  });

  it('keeps the GitHub row and the pick when the next answer fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { draft, starts } = await RepositoryDrafts.unpicked();
    draft.pickRepository('orchard/app');

    const asked = draft.check();
    starts.questions[1]?.reject(new Error('down'));
    await asked;

    expect(draft.rows.map(({ id }) => id)).toEqual(['github', 'bench']);
    expect(draft.repositoryChoice.repository).toBe('orchard/app');
  });

  it('is not asked for once an answer names the objective’s repository', async () => {
    const { draft, starts } = await RepositoryDrafts.unpicked();

    const asked = draft.check();
    starts.answerRepository(1, 'orchard/app');
    await asked;

    expect(draft.repositoryChoice.suggested).toBeNull();
    expect(draft.canStart).toBe(true);
  });
});
