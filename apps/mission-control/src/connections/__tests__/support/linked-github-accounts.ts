import { InMemoryLinkedAccountRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';

export class LinkedGithubAccounts {
  /** A store where each person, by user id, has linked the GitHub login given for them. */
  static of(
    logins: Readonly<Record<string, string>>,
  ): InMemoryLinkedAccountRepository {
    const linkedAccounts = new InMemoryLinkedAccountRepository();
    for (const [userId, login] of Object.entries(logins)) {
      LinkedGithubAccounts.link({ linkedAccounts, userId, login });
    }
    return linkedAccounts;
  }

  static link(props: {
    linkedAccounts: InMemoryLinkedAccountRepository;
    userId: string;
    login: string;
  }): void {
    props.linkedAccounts.rows.set(`${props.userId}:github`, {
      userId: props.userId,
      account: {
        provider: 'github',
        externalId: `id-${props.login}`,
        url: `https://github.com/${props.login}`,
        login: props.login,
        kind: 'user',
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    });
  }
}
