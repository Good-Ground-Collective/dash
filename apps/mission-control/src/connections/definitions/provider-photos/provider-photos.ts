import type { ConnectedAccount } from '@dash/integrations-core';

/** 72 px, twice the 36 px the account menu draws. */
const photoSize = 72;

/** Where a person's photo is on the provider, from the account they linked. */
export class ProviderPhotos {
  /** The provider serves a user's photo by numeric id, so no API call is needed. `null` for other providers and for an id that is not numeric. */
  static of(account: ConnectedAccount): string | null {
    if (account.provider !== 'github' || !/^\d+$/u.test(account.externalId)) {
      return null;
    }
    return `https://avatars.githubusercontent.com/u/${account.externalId}?v=4&s=${photoSize}`;
  }
}
