import { describe, expect, it } from 'vitest';
import { GithubFollowCount } from '#lib/objectives/github-follow-count.ts';

describe('GithubFollowCount.label', () => {
  it('counts what is followed', () => {
    expect(GithubFollowCount.label(3)).toBe('(3 followed)');
  });

  it('describes the fallback when nothing is followed', () => {
    expect(GithubFollowCount.label(0)).toBe(
      '(Showing your 10 most recently updated Projects)',
    );
  });
});
