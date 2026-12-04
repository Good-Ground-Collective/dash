import { describe, expect, it } from 'vitest';
import { HttpGithubGuests } from '#lib/api/github-guests/github-guests.ts';
import { GithubGuestFlow } from '#lib/connections/github-guest-flow.ts';

const guestId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0005';
const guest = {
  id: guestId,
  organization: 'acme-widgets',
  viewerLogin: 'ada-example',
  token: { set: true, lastFour: 'wxyz', fineGrained: false },
  reviewAccess: 'unknown',
  expiresAt: '2026-12-31T00:00:00.000Z',
  checkedAt: '2026-11-30T12:00:00.000Z',
  connectedAt: '2026-11-30T12:00:00.000Z',
};
const entered = {
  organization: ' acme-widgets ',
  token: ' ghp_synthetic_wxyz ',
};

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers each call with the next of `answers`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: GithubGuestFlow;
  private readonly answers: (() => Response)[];

  constructor(props: { answers: (() => Response)[] }) {
    this.answers = [...props.answers];
    this.flow = new GithubGuestFlow({
      guests: new HttpGithubGuests({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          const answer = this.answers.shift();
          return answer === undefined
            ? new Response(null, { status: 500 })
            : answer();
        },
      }),
    });
  }

  static refusal(props: { status: number; code: string; message: string }) {
    return () =>
      Response.json(
        { code: props.code, message: props.message },
        { status: props.status },
      );
  }
}

describe('GithubGuestFlow loading and adding', () => {
  it('lists the guest connections Mission Control has', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ guests: [guest] })],
    });

    expect(await harness.flow.load()).toEqual({
      kind: 'guests',
      guests: [guest],
      added: null,
      warning: null,
    });
    expect(harness.sent).toEqual([
      {
        url: 'https://api.example.test/api/github/guests',
        method: 'GET',
        body: '',
      },
    ]);
  });

  it('adds the trimmed organization and token with a POST, then lists the guest connections', async () => {
    const harness = new Harness({
      answers: [
        () => Response.json({ ...guest, warning: null }, { status: 201 }),
        () => Response.json({ guests: [guest] }),
      ],
    });

    const outcome = await harness.flow.add(entered);

    expect(outcome).toEqual({
      kind: 'guests',
      guests: [guest],
      added: 'acme-widgets',
      warning: null,
    });
    expect(harness.sent[0]).toEqual({
      url: 'https://api.example.test/api/github/guests',
      method: 'POST',
      body: JSON.stringify({
        organization: 'acme-widgets',
        token: 'ghp_synthetic_wxyz',
      }),
    });
  });
});

describe('GithubGuestFlow warning about a token', () => {
  it('carries the warning Mission Control gives about the token added', async () => {
    const warning =
      'This token also carries workflow, which Dash doesn’t need.';
    const harness = new Harness({
      answers: [
        () => Response.json({ ...guest, warning }, { status: 201 }),
        () => Response.json({ guests: [guest] }),
      ],
    });

    expect(await harness.flow.add(entered)).toMatchObject({
      added: 'acme-widgets',
      warning,
    });
  });

  it('asks for what is missing without calling Mission Control', async () => {
    const harness = new Harness({ answers: [] });

    const outcome = await harness.flow.add({ ...entered, token: '  ' });

    expect(outcome).toMatchObject({ kind: 'problem', aboutInput: true });
    expect(harness.sent).toEqual([]);
  });
});

describe('GithubGuestFlow refusals', () => {
  it('shows the message of a refused token, without the token', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 422,
          code: 'GITHUB_GUEST_REFUSED',
          message: 'That token can change things in GitHub.',
        }),
      ],
    });

    const outcome = await harness.flow.add(entered);

    expect(outcome).toEqual({
      kind: 'problem',
      message: 'That token can change things in GitHub.',
      aboutInput: true,
    });
    expect(JSON.stringify(outcome)).not.toContain('ghp_synthetic_wxyz');
  });

  it('says a generic thing when Mission Control fails without a message to show', async () => {
    const harness = new Harness({
      answers: [
        () => new Response('<html>bad gateway</html>', { status: 502 }),
      ],
    });

    expect(await harness.flow.add(entered)).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t add that token. Try again.',
      aboutInput: false,
    });
  });

  it('faults the entered values only for a refusal, not for an outage', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 502,
          code: 'GITHUB_GUEST_UNAVAILABLE',
          message: 'GitHub didn’t answer.',
        }),
      ],
    });

    expect(await harness.flow.add(entered)).toMatchObject({
      message: 'GitHub didn’t answer.',
      aboutInput: false,
    });
  });

  it('reports a signed-out session', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 401,
          code: 'SIGN_IN_REQUIRED',
          message: 'Sign in',
        }),
      ],
    });

    expect(await harness.flow.load()).toEqual({ kind: 'signed-out' });
  });
});

describe('GithubGuestFlow removing', () => {
  it('removes a guest connection with a DELETE and answers the ones left', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ guests: [] })],
    });

    expect(await harness.flow.remove({ id: guestId })).toEqual({
      kind: 'guests',
      guests: [],
      added: null,
      warning: null,
    });
    expect(harness.sent[0]).toMatchObject({
      url: `https://api.example.test/api/github/guests/${guestId}`,
      method: 'DELETE',
    });
  });
});
