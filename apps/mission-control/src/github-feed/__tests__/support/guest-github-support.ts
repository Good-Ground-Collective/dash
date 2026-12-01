import type {
  GuestActivity,
  GuestActivityFeed,
  GuestActivityQuery,
} from '@dash/integrations-core';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';

/** A token no real GitHub issued. */
export const guestFixtureToken = 'github_pat_synthetic_read_only';

/** A guest activity feed that answers with a set activity, or fails, and records each query. */
export class FakeGuestActivityFeed implements GuestActivityFeed {
  readonly queries: GuestActivityQuery[] = [];
  activity: GuestActivity = {
    ...GithubFeedFixtures.activity(),
    viewerLogin: 'ada',
  };
  failure: Error | null = null;

  async read(query: GuestActivityQuery): Promise<GuestActivity> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.activity;
  }
}

/** The tokens of guest connections as the vault would open them; one not set here no longer opens. */
export class FakeGuestTokens implements Pick<GithubGuestVault, 'open'> {
  readonly tokens = new Map<string, { organization: string; token: string }>();

  async open(props: {
    connectionId: string;
  }): Promise<{ organization: string; token: string } | null> {
    await Promise.resolve();
    return this.tokens.get(props.connectionId) ?? null;
  }
}
