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

  describe('ObjectiveSources.chip', () => {
    it('marks every provider but GitHub', () => {
      expect(ObjectiveSources.chip('github')).toBeNull();
      expect(ObjectiveSources.chip('jira')).toBe('Jira');
    });
  });
});
