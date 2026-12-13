import { describe, expect, it } from 'vitest';
import { GithubFollowCount } from '#lib/objectives/github-follow-count.ts';

describe('GithubFollowCount.label', () => {
  it('counts what is followed', () => {
    expect(GithubFollowCount.label(3)).toBe('(3 followed)');
  });

  it('counts nothing followed as zero', () => {
    expect(GithubFollowCount.label(0)).toBe('(0 followed)');
  });
});
