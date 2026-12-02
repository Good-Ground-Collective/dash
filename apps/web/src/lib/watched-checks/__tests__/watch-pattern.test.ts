import { describe, expect, it } from 'vitest';
import { WatchPattern } from '#lib/watched-checks/watch-pattern.ts';

describe('WatchPattern.matches', () => {
  it.each([
    ['release', 'release', true],
    ['release', 'release-notes', false],
    ['Deploy*', 'Deploy to Staging', true],
    ['Deploy*', 'Deploy', true],
    ['Deploy*', 'deploy to staging', false],
    ['*', 'anything', true],
  ])('%s against %s is %s', (pattern, checkName, expected) => {
    expect(WatchPattern.matches({ pattern, checkName })).toBe(expected);
  });
});

describe('WatchPattern.coversRepository', () => {
  it.each([
    ['*', 'think-lp/lps-api', true],
    ['lps-*', 'think-lp/lps-api', true],
    ['lps-*', 'think-lp/LPS-client', true],
    ['lps-*', 'think-lp/dash', false],
    ['lps-api', 'think-lp/lps-api', true],
    ['think-lp/lps-*', 'think-lp/lps-api', true],
    ['think-lp/lps-*', 'other/lps-api', false],
  ])('%s against %s is %s', (pattern, repository, expected) => {
    expect(WatchPattern.coversRepository({ pattern, repository })).toBe(
      expected,
    );
  });
});

describe('WatchPattern.repositories', () => {
  it.each([
    ['*', 'Every repo'],
    ['lps-*', 'Repos starting with “lps-”'],
    ['lps-api', 'Repo “lps-api”'],
  ])('%s means %s', (pattern, expected) => {
    expect(WatchPattern.repositories(pattern)).toBe(expected);
  });
});

describe('WatchPattern.meaning', () => {
  it.each([
    ['release', 'Exact check name'],
    ['Deploy*', 'Check name starts with “Deploy”'],
    ['*', 'Every check'],
  ])('%s means %s', (pattern, expected) => {
    expect(WatchPattern.meaning(pattern)).toBe(expected);
  });
});
