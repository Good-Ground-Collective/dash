import { describe, expect, it } from 'vitest';

import { TrackerScopes } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';

describe('building a scope key', () => {
  it('lowercases a GitHub login', () => {
    expect(TrackerScopes.github('Acme-Inc')).toBe('github:acme-inc');
  });

  it('lowercases a Jira site and upper-cases its space key', () => {
    expect(TrackerScopes.jira('Acme.Atlassian.net', 'dl')).toBe(
      'jira:acme.atlassian.net/DL',
    );
  });
});

describe('parsing a scope key', () => {
  it('reads a GitHub key in its normal case', () => {
    expect(TrackerScopes.parse('github:Acme')).toEqual({
      provider: 'github',
      key: 'github:acme',
      login: 'acme',
    });
  });

  it('reads a Jira key in its normal case', () => {
    expect(TrackerScopes.parse('jira:Acme.Atlassian.net/dl')).toEqual({
      provider: 'jira',
      key: 'jira:acme.atlassian.net/DL',
      site: 'acme.atlassian.net',
      spaceKey: 'DL',
    });
  });

  it.each([
    '',
    'acme',
    'github:',
    'github:acme/store',
    'jira:acme.atlassian.net',
    'jira:acme.atlassian.net/',
    'gitlab:acme',
  ])('answers null for “%s”', (key) => {
    expect(TrackerScopes.parse(key)).toBeNull();
  });
});

describe('the scope of a GitHub issue', () => {
  it('is the owner of its repository', () => {
    expect(
      TrackerScopes.ofGithubUrl('https://github.com/Acme/store/issues/12'),
    ).toBe('github:acme');
  });

  it.each([
    'https://github.com/orgs/acme/projects/2',
    'https://github.com/acme/store/pull/12',
    'https://example.com/acme/store/issues/12',
    'http://github.com/acme/store/issues/12',
    'not a url',
  ])('is null for %s', (url) => {
    expect(TrackerScopes.ofGithubUrl(url)).toBeNull();
  });
});

describe('the scope of a Jira issue', () => {
  it('is its site and the prefix of its key', () => {
    expect(
      TrackerScopes.ofJiraUrl('https://Acme.atlassian.net/browse/DL-12'),
    ).toBe('jira:acme.atlassian.net/DL');
  });

  it.each([
    'https://acme.atlassian.net/jira/software/projects/DL',
    'https://acme.atlassian.net/browse/DL',
    'not a url',
  ])('is null for %s', (url) => {
    expect(TrackerScopes.ofJiraUrl(url)).toBeNull();
  });
});
