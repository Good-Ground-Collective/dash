import { describe, expect, it } from 'vitest';

import { ProviderPhotos } from '#src/connections/definitions/provider-photos/provider-photos.ts';

const account = {
  provider: 'github',
  externalId: '583231',
  url: 'https://github.com/octocat',
  login: 'octocat',
  kind: 'user',
} as const;

describe('ProviderPhotos', () => {
  it('points at the photo for the numeric user id', () => {
    expect(ProviderPhotos.of(account)).toBe(
      'https://avatars.githubusercontent.com/u/583231?v=4&s=72',
    );
  });

  it('has none for another provider or an id that is not numeric', () => {
    expect(ProviderPhotos.of({ ...account, provider: 'gitlab' })).toBeNull();
    expect(ProviderPhotos.of({ ...account, externalId: 'MDQ6' })).toBeNull();
  });
});
