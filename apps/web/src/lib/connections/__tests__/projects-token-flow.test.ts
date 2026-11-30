import { describe, expect, it } from 'vitest';
import { HttpProjectsTokens } from '#lib/api/projects-tokens/projects-tokens.ts';
import { ProjectsTokenFlow } from '#lib/connections/projects-token-flow.ts';

const connectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0003';

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers every call with `answer`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: ProjectsTokenFlow;

  constructor(props: { answer: () => Response }) {
    this.flow = new ProjectsTokenFlow({
      connectionId,
      tokens: new HttpProjectsTokens({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          return props.answer();
        },
      }),
    });
  }
}

describe('ProjectsTokenFlow saving', () => {
  it('saves the trimmed token with a PUT and reports what Mission Control kept', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({
          set: true,
          lastFour: '6789',
          scopes: ['repo', 'read:project'],
          warning: 'Consider a read:project-only token.',
        }),
    });

    const outcome = await harness.flow.save('  ghp_fakeToken6789  ');

    expect(outcome).toEqual({
      kind: 'stored',
      status: { set: true, lastFour: '6789', scopes: ['repo', 'read:project'] },
      warning: 'Consider a read:project-only token.',
    });
    expect(harness.sent).toEqual([
      {
        url: `https://api.example.test/api/connections/${connectionId}/projects-token`,
        method: 'PUT',
        body: JSON.stringify({ token: 'ghp_fakeToken6789' }),
      },
    ]);
  });

  it('asks for a token without calling Mission Control when the field is empty', async () => {
    const harness = new Harness({ answer: () => Response.json({}) });

    expect(await harness.flow.save('   ')).toEqual({
      kind: 'problem',
      message: 'Paste the token GitHub showed you.',
    });
    expect(harness.sent).toEqual([]);
  });
});

describe('ProjectsTokenFlow refusals', () => {
  it('shows Mission Control’s own message when it refuses the token or rate-limits', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json(
          {
            code: 'PROJECTS_TOKEN_REFUSED',
            message: 'That is a fine-grained token.',
          },
          { status: 422 },
        ),
    });

    expect(await harness.flow.save('ghp_fakeToken6789')).toEqual({
      kind: 'problem',
      message: 'That is a fine-grained token.',
    });
  });

  it('does not repeat an unexpected failure’s message, which could say more than the person should see', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json(
          { code: 'INTERNAL', message: 'connect ECONNREFUSED 10.0.0.1:5432' },
          { status: 500 },
        ),
    });

    expect(await harness.flow.save('ghp_fakeToken6789')).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t save that token. Try again.',
    });
  });
});

describe('ProjectsTokenFlow reading and removing', () => {
  it('reports a signed-out session', async () => {
    const harness = new Harness({
      answer: () =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
    });

    expect(await harness.flow.load()).toEqual({ kind: 'signed-out' });
  });

  it('removes the token with a DELETE and reads back not set', async () => {
    const harness = new Harness({
      answer: () => Response.json({ set: false, lastFour: null, scopes: [] }),
    });

    expect(await harness.flow.remove()).toEqual({
      kind: 'stored',
      status: { set: false, lastFour: null, scopes: [] },
      warning: null,
    });
    expect(harness.sent[0]?.method).toBe('DELETE');
  });
});
