interface StubCall {
  pathname: string;
  signedIn: boolean;
}

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /integrations/github/connect`: the person is `ada-dev`, and
 * `acme-labs/api` branches from `trunk`. `POST /integrations/github/__stub/connect-second-repository`
 * adds `acme-labs/web`, branching from `develop`, until the next reset.
 */
export class GithubConnectStatusStub {
  private repositories = [
    { fullName: 'acme-labs/api', defaultBranch: 'trunk' },
  ];

  reset(): void {
    this.repositories = this.repositories.slice(0, 1);
  }

  /** `null` for any other path. */
  reply(call: StubCall): StubJson | null {
    if (
      call.pathname === '/integrations/github/__stub/connect-second-repository'
    ) {
      this.repositories = [
        ...this.repositories.slice(0, 1),
        { fullName: 'acme-labs/web', defaultBranch: 'develop' },
      ];
      return { status: 200, body: {} };
    }
    if (call.pathname !== '/integrations/github/connect') return null;
    if (!call.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    return {
      status: 200,
      body: {
        account: { login: 'ada-dev' },
        connections: [{ repositories: this.repositories }],
      },
    };
  }
}
