import { describe, expect, it } from 'vitest';
import { HttpGithubAccounts } from '#lib/api/github-accounts.ts';
import { ConnectGithubFlow } from '#lib/connections/connect-github-flow.ts';

const installed = {
  state: 'installed',
  installationId: '7',
  repositorySelection: 'all',
  repositoryCount: 12,
  suspended: false,
  incomplete: false,
  settingsUrl: 'https://github.com/settings/installations/7',
};

/** Sample accounts as Mission Control lists them. */
class Sample {
  static account(login: string, kind: 'user' | 'organization') {
    return {
      externalId: login,
      login,
      kind,
      url: `https://github.com/${login}`,
      avatarUrl: null,
      role: kind === 'user' ? 'personal' : 'member',
    };
  }
}

/** A flow over a Mission Control that answers every call with `answer`. */
class Harness {
  readonly returnTos: string[] = [];
  readonly flow: ConnectGithubFlow;
  readonly accounts: HttpGithubAccounts;

  constructor(props: { answer: () => Response | Promise<Response> }) {
    this.accounts = new HttpGithubAccounts({
      baseUrl: 'https://api.example.test',
      fetch: async (input) => {
        this.returnTos.push(
          new URL(String(input)).searchParams.get('returnTo') ?? '',
        );
        return props.answer();
      },
    });
    this.flow = new ConnectGithubFlow({
      accounts: this.accounts,
      returnTo: '/settings/connections',
    });
  }
}

describe('ConnectGithubFlow', () => {
  it('starts loading', () => {
    expect(ConnectGithubFlow.start()).toEqual({ state: 'loading' });
  });

  it('refuses a return path outside the web app when built', () => {
    const accounts = new HttpGithubAccounts({
      baseUrl: 'https://api.example.test',
      fetch: async () => Response.json({}),
    });

    for (const returnTo of ['https://evil.example/', '/settings?tab=1']) {
      expect(() => new ConnectGithubFlow({ accounts, returnTo })).toThrow(
        /path in the web app/u,
      );
    }
  });

  it('offers to authorize before GitHub is linked', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({
          status: 'authorize',
          authorizeUrl: 'https://github.com/login/oauth/authorize?state=s',
        }),
    });

    const state = await harness.flow.load();

    expect(state).toEqual({
      state: 'authorize',
      authorizeUrl: 'https://github.com/login/oauth/authorize?state=s',
    });
    expect(harness.returnTos).toEqual(['/settings/connections']);
    expect(ConnectGithubFlow.summary(state)).toBe(
      'GitHub isn’t connected yet.',
    );
  });

  it('lists the linked accounts and counts the installed ones', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({
          status: 'linked',
          addAccountUrl: 'https://github.com/apps/dash/installations/new',
          accounts: [
            { account: Sample.account('ada', 'user'), install: installed },
            {
              account: Sample.account('acme', 'organization'),
              install: {
                state: 'installable',
                installUrl: 'https://github.com/apps/dash/installations/new',
              },
            },
          ],
        }),
    });

    const state = await harness.flow.load();

    expect(state.state).toBe('linked');
    expect(state.state === 'linked' && state.accounts).toHaveLength(2);
    expect(state).toMatchObject({ login: 'ada' });
    expect(ConnectGithubFlow.summary(state)).toBe(
      '2 GitHub accounts, 1 installed.',
    );
  });
});

describe('ConnectGithubFlow failures', () => {
  it('says so when there is no active workspace', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    });

    expect(await harness.flow.load()).toEqual({
      state: 'failed',
      error: 'No active workspace',
    });
  });

  it('reports a signed-out person separately from a failure', async () => {
    const signedOut = new Harness({
      answer: () =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
    });
    const down = new Harness({
      answer: () => new Response('down', { status: 503 }),
    });
    const unreachable = new Harness({
      answer: async () => Promise.reject(new TypeError('fetch failed')),
    });

    expect(await signedOut.flow.load()).toEqual({ state: 'signed-out' });
    for (const harness of [down, unreachable]) {
      const state = await harness.flow.load();
      expect(state.state).toBe('failed');
      expect(ConnectGithubFlow.summary(state)).toBe('');
    }
  });
});

describe('ConnectGithubFlow unlink', () => {
  it('names no linked login when the list has no personal account', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({
          status: 'linked',
          addAccountUrl: 'https://github.com/apps/dash/installations/new',
          accounts: [
            {
              account: Sample.account('acme', 'organization'),
              install: installed,
            },
          ],
        }),
    });

    expect(await harness.flow.load()).toMatchObject({ login: null });
  });

  it.each([
    {
      response: () => new Response(null, { status: 204 }),
      outcome: { kind: 'unlinked' },
    },
    {
      response: () => Response.json({}, { status: 401 }),
      outcome: { kind: 'signed-out' },
    },
    {
      response: () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
      outcome: { kind: 'problem', message: 'No active workspace' },
    },
    {
      response: () => new Response('down', { status: 503 }),
      outcome: {
        kind: 'problem',
        message: 'Dash couldn’t unlink GitHub. Try again.',
      },
    },
  ])('answers $outcome', async ({ response, outcome }) => {
    const harness = new Harness({ answer: response });

    expect(await harness.flow.unlink({ accounts: harness.accounts })).toEqual(
      outcome,
    );
  });
});
