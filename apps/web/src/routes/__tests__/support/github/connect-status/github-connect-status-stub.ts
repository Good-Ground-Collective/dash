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
 * `acme-labs/api` branches from `trunk`.
 */
export class GithubConnectStatusStub {
  /** `null` for any other path. */
  reply(call: StubCall): StubJson | null {
    if (call.pathname !== '/integrations/github/connect') return null;
    if (!call.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    return {
      status: 200,
      body: {
        account: { login: 'ada-dev' },
        connections: [
          {
            repositories: [
              { fullName: 'acme-labs/api', defaultBranch: 'trunk' },
            ],
          },
        ],
      },
    };
  }
}
