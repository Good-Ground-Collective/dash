import { describe, expect, it } from 'vitest';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';

describe('ObjectiveSources.label', () => {
  it.each([
    ['github', 'GitHub'],
    ['jira', 'Jira'],
    ['linear', 'Linear'],
  ])('names %s as %s', (provider, label) => {
    expect(ObjectiveSources.label(provider)).toBe(label);
  });

  describe('ObjectiveSources.labelsEpics', () => {
    it('is true for GitHub and false for Jira', () => {
      expect(ObjectiveSources.labelsEpics('github')).toBe(true);
      expect(ObjectiveSources.labelsEpics('jira')).toBe(false);
    });
  });

  describe('ObjectiveSources.connectionName', () => {
    it('names a Jira connection by its site and any other by its login', () => {
      expect(
        ObjectiveSources.connectionName({
          accountLogin: 'Ada Example',
          site: 'acme.atlassian.net',
        }),
      ).toBe('acme.atlassian.net');
      expect(
        ObjectiveSources.connectionName({ accountLogin: 'acme', site: null }),
      ).toBe('acme');
    });
  });
});
