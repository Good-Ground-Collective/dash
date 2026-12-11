import { describe, expect, it } from 'vitest';
import { QualifiedIssueId } from '#lib/objectives/mission/qualified-issue-id.ts';

describe('QualifiedIssueId.parse', () => {
  it('reads an owner, a repository and a number', () => {
    expect(QualifiedIssueId.parse('other-org/dash.app#842')).toEqual({
      owner: 'other-org',
      repository: 'dash.app',
      number: '842',
    });
  });

  it.each(['842', '#842', 'DL-11', 'acme/api', 'acme/api#', 'a/b/c#1'])(
    'reads nothing from %j',
    (id) => {
      expect(QualifiedIssueId.parse(id)).toBeNull();
    },
  );
});

describe('QualifiedIssueId.matchesUrl', () => {
  it.each([
    ['acme/api#9', 'https://github.com/acme/api/issues/9', true],
    ['Acme/API#9', 'https://github.com/acme/api/issues/9', true],
    ['acme/api#9', 'https://github.com/acme/api/issues/9?x=1#top', true],
    ['acme/api#9', 'https://github.com/acme/api/issues/90', false],
    ['acme/api#9', 'https://github.com/xacme/api/issues/9', false],
    ['acme/api#9', 'https://github.com/acme/api2/issues/9', false],
    ['9', 'https://github.com/acme/api/issues/9', false],
  ])('matches %j to %s: %s', (id, url, expected) => {
    expect(QualifiedIssueId.matchesUrl(id, url)).toBe(expected);
  });
});

describe('QualifiedIssueId.fromUrl', () => {
  it('reads the repository and number of a GitHub issue URL', () => {
    expect(
      QualifiedIssueId.fromUrl('https://github.com/acme/api/issues/11?x=1'),
    ).toEqual({ owner: 'acme', repository: 'api', number: '11' });
  });

  it.each([
    'https://example.atlassian.net/browse/DL-11',
    'https://github.com/acme/api/pull/11',
  ])('reads nothing from %j', (url) => {
    expect(QualifiedIssueId.fromUrl(url)).toBeNull();
  });
});
