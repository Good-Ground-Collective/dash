export const guestHarbor = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0004';

/** The guest connection of the populated feed: a made-up organization read with a person's own token. */
export class GithubFeedGuests {
  static connection(minutesAgo: number) {
    return {
      id: guestHarbor,
      accountLogin: 'quiet-harbor',
      kind: 'guest',
      accountKind: 'organization',
      lastSyncedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      lastError: null,
      truncated: false,
      defaultBranchNotice:
        'Dash reads at most 30 repositories per sync for quiet-harbor; 12 more matched your watch rules.',
    };
  }

  /** A repository a rule covers that the token cannot read, with the reason. */
  static unreadable() {
    return [
      {
        repository: {
          fullName: 'quiet-harbor/ledger',
          url: 'https://github.com/quiet-harbor/ledger',
        },
        connectionIds: [guestHarbor],
        reason:
          'GitHub refused to show this repository to your token. If the organization uses SAML single sign-on, authorize the token for it.',
      },
    ];
  }
}
