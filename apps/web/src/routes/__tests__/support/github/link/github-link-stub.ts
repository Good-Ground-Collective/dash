import type { StubAccount } from '#support/github/github-stub-accounts.ts';

interface LinkAnswer {
  status: number;
  body: object;
}

const linkPath = '/api/connections/github/link';
const unlinksPath = '/integrations/github/__stub/unlinks';

/**
 * Mission Control's `DELETE /api/connections/github/link` for the e2e tests, with a switch that
 * refuses it, a count of the requests received, and a login to give the person's own account.
 */
export class GithubLinkStub {
  private refusing = false;
  private received = 0;
  private login: string | null = null;

  reset(): void {
    this.refusing = false;
    this.received = 0;
    this.login = null;
  }

  /** Applies the `link-refuse` or `link-login` switch; `false` for any other page. */
  change(props: { page: string; query: URLSearchParams }): boolean {
    if (props.page === '/__stub/link-refuse') {
      this.refusing = props.query.get('on') === 'true';
    } else if (props.page === '/__stub/link-login') {
      this.login = props.query.get('login');
    } else {
      return false;
    }
    return true;
  }

  /** `accounts` with the person's own account under the login the test gave it. */
  named(accounts: StubAccount[]): StubAccount[] {
    const login = this.login;
    if (login === null) return accounts;
    return accounts.map((account) =>
      account.role === 'personal' ? { ...account, login } : account,
    );
  }

  /** The answer to the unlink route or the count of its requests, or `null` for any other request. */
  reply(props: {
    method: string;
    pathname: string;
    signedIn: boolean;
    unlink: () => void;
  }): LinkAnswer | null {
    if (props.pathname === unlinksPath) {
      return { status: 200, body: { count: this.received } };
    }
    if (props.method !== 'DELETE' || !GithubLinkStub.handles(props.pathname)) {
      return null;
    }
    this.received += 1;
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.refusing) {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }

    props.unlink();
    return { status: 204, body: {} };
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return pathname === linkPath;
  }
}
