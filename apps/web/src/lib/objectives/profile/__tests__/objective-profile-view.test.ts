import { describe, expect, it } from 'vitest';
import { ObjectiveProfileView } from '#lib/objectives/profile/objective-profile-view.ts';

const engineer = {
  name: 'Grace Hopper',
  avatarUrl: 'https://avatars.example.test/grace.png',
  source: 'jira-epic',
  inherited: false,
} as const;

describe('ObjectiveProfileView engineer', () => {
  it('names the engineer, flagging one taken from the idea', () => {
    expect(
      ObjectiveProfileView.engineer({ description: null, engineer }),
    ).toEqual({
      name: 'Grace Hopper',
      avatarUrl: 'https://avatars.example.test/grace.png',
      fromIdea: false,
    });
    expect(
      ObjectiveProfileView.engineer({
        description: null,
        engineer: { ...engineer, inherited: true },
      })?.fromIdea,
    ).toBe(true);
  });

  it('has no engineer when the tracker names none', () => {
    expect(
      ObjectiveProfileView.engineer({ description: null, engineer: null }),
    ).toBeNull();
  });
});

describe('ObjectiveProfileView description', () => {
  it('keeps the Markdown as stored', () => {
    expect(
      ObjectiveProfileView.description({
        description: '# Why\n\nBecause.',
        engineer: null,
      }),
    ).toBe('# Why\n\nBecause.');
  });

  it('treats a missing or blank description as none', () => {
    expect(
      ObjectiveProfileView.description({ description: null, engineer: null }),
    ).toBeNull();
    expect(
      ObjectiveProfileView.description({
        description: '  \n ',
        engineer: null,
      }),
    ).toBeNull();
  });
});
