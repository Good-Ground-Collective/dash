import type {
  GuestActivity,
  GuestActivityFeed,
  GuestActivityQuery,
} from '@dash/integrations-core';

import type {
  GithubGuestVault,
  OpenedGithubGuest,
  ReviewAccess,
} from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';

/** A token no real GitHub issued. */
export const guestFixtureToken = 'github_pat_synthetic_read_only';

/** A guest activity feed that answers with a set activity, or fails, and records each query. */
export class FakeGuestActivityFeed implements GuestActivityFeed {
  readonly queries: GuestActivityQuery[] = [];
  activity: GuestActivity = {
    ...GithubFeedFixtures.activity(),
    viewerLogin: 'ada',
    defaultBranchNotice: null,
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

/** The tokens of guest connections as the vault would open them; one not set here, or listed in `unopenable`, no longer opens; `reviewAccess` still answers for a stored one that does not open, as the real vault does. What is known of whether each may post reviews is `unknown` unless set in `reviewAccesses`. */
export class FakeGuestTokens implements Pick<
  GithubGuestVault,
  'open' | 'reviewAccess'
> {
  readonly tokens = new Map<string, OpenedGithubGuest>();
  readonly reviewAccesses = new Map<string, ReviewAccess>();
  /** Connections stored whose token no longer opens, as after the guest token secret changed. */
  readonly unopenable = new Set<string>();

  async reviewAccess(props: {
    connectionId: string;
  }): Promise<{ viewerLogin: string; reviewAccess: ReviewAccess } | null> {
    await Promise.resolve();
    const stored = this.tokens.get(props.connectionId);
    if (stored === undefined && !this.unopenable.has(props.connectionId)) {
      return null;
    }
    return {
      viewerLogin: stored?.viewerLogin ?? 'ada-example',
      reviewAccess: this.reviewAccesses.get(props.connectionId) ?? 'unknown',
    };
  }

  async open(props: {
    connectionId: string;
  }): Promise<OpenedGithubGuest | null> {
    await Promise.resolve();
    return this.tokens.get(props.connectionId) ?? null;
  }
}
