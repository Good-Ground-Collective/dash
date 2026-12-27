import {
  type StubAccount,
  GithubStubAccounts,
} from '#support/github/github-stub-accounts.ts';

interface LookupAnswer {
  status: number;
  body: object;
}

/** Organisations a lookup finds that the list doesn't show. */
export const findableOrganizations = ['globex', 'initech'];

/**
 * Mission Control's `/integrations/github/accounts/lookup` for the e2e tests. It finds the listed
 * accounts and the `findableOrganizations`, whose install link records a request.
 */
export class GithubLookupStub {
  /** Numbers each lookup's install link, standing in for the fresh signed state Mission Control gives it. */
  private lookups = 0;

  reset(): void {
    this.lookups = 0;
  }

  reply(props: {
    accounts: StubAccount[];
    origin: string;
    signedIn: boolean;
    returnTo: string;
    login: string;
  }): LookupAnswer {
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const stub = `${props.origin}/integrations/github/__stub`;
    const query = `returnTo=${encodeURIComponent(props.returnTo)}`;
    const index = props.accounts.findIndex(
      ({ login }) => login === props.login,
    );
    const listed = props.accounts[index];
    if (listed !== undefined) {
      const entry = GithubStubAccounts.toWire({
        account: listed,
        index,
        stub,
        query,
      });
      return { status: 200, body: { status: 'found', entry } };
    }
    if (!findableOrganizations.includes(props.login)) {
      return { status: 200, body: { status: 'missing' } };
    }
    const entry = GithubStubAccounts.toWire({
      account: GithubStubAccounts.organisation(props.login),
      index: props.accounts.length,
      stub,
      query,
    });
    return {
      status: 200,
      body: {
        status: 'found',
        entry: {
          ...entry,
          install: {
            state: 'requestable',
            installUrl: `${stub}/request?login=${props.login}&link=${String(++this.lookups)}&${query}`,
          },
        },
      },
    };
  }
}
