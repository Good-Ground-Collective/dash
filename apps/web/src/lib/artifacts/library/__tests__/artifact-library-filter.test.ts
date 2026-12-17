import { describe, expect, it } from 'vitest';
import { ArtifactLibraryFilter } from '#lib/artifacts/library/artifact-library-filter.ts';

class Address {
  static at(search: string): URL {
    return new URL(`http://dash.test/artifacts${search}`);
  }
}

describe('ArtifactLibraryFilter.of', () => {
  it('reads the kind and the title text from the address', () => {
    expect(
      ArtifactLibraryFilter.of(Address.at('?kind=document&query=%20login%20')),
    ).toEqual({
      kind: 'document',
      query: 'login',
    });
  });

  it('narrows nothing for no search, a kind it does not know or a search of blanks', () => {
    expect(ArtifactLibraryFilter.of(Address.at(''))).toEqual({
      kind: null,
      query: '',
    });
    expect(
      ArtifactLibraryFilter.of(Address.at('?kind=hologram&query=%20')),
    ).toEqual({
      kind: null,
      query: '',
    });
  });

  it('cuts a search at the length Mission Control accepts and drops NUL characters', () => {
    const long = 'a'.repeat(300);

    const filter = ArtifactLibraryFilter.of(Address.at(`?query=${long}%00`));

    expect(filter.query).toHaveLength(ArtifactLibraryFilter.MAX_QUERY);
    expect(filter.query).not.toContain('\u0000');
  });

  it('says whether it narrows', () => {
    expect(ArtifactLibraryFilter.narrows({ kind: null, query: '' })).toBe(
      false,
    );
    expect(ArtifactLibraryFilter.narrows({ kind: 'html', query: '' })).toBe(
      true,
    );
    expect(ArtifactLibraryFilter.narrows({ kind: null, query: 'a' })).toBe(
      true,
    );
  });
});
