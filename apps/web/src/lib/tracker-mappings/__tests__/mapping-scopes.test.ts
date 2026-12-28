import { describe, expect, it } from 'vitest';
import { MappingScopes } from '#lib/tracker-mappings/mapping-scopes.ts';

const space = { name: null, site: 'acme.atlassian.net', github: null };

describe('MappingScopes.detail of a space', () => {
  it('gives the space’s name and site', () => {
    expect(MappingScopes.detail({ ...space, name: 'Northbound' })).toBe(
      'Northbound · acme.atlassian.net',
    );
  });

  it('gives the site alone until the name has been read', () => {
    expect(MappingScopes.detail(space)).toBe('acme.atlassian.net');
  });
});
