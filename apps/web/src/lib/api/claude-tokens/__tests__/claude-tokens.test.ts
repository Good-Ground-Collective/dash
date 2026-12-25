import { describe, expect, it } from 'vitest';
import { HttpClaudeTokens } from '#lib/api/claude-tokens/claude-tokens.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const tokenId = '10000000-0000-4000-8000-000000000001';
const agentId = '20000000-0000-4000-8000-000000000001';
const token = {
  id: tokenId,
  label: 'Laptop',
  lastFour: 'wxyz',
  broken: false,
  fiveHour: null,
  lastUsedAt: null,
  lentTo: [{ agentProfileId: agentId, pinned: false }],
};
const fakeValue = 'fake-claude-token-for-tests-wxyz';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  constructor(private readonly respond: (url: string) => Response) {}

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond(String(input));
  };

  client(): HttpClaudeTokens {
    return new HttpClaudeTokens({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpClaudeTokens', () => {
  it('names the agents each token is lent to, archived ones included', async () => {
    const recording = new RecordingFetch((url) =>
      url.includes('agent-profiles')
        ? Response.json({ profiles: [{ id: agentId, name: 'Reviewer' }] })
        : Response.json({ tokens: [token] }),
    );

    const tokens = await recording.client().list();

    expect(tokens).toMatchObject([{ agentNames: ['Reviewer'] }]);
    expect(recording.calls.map(({ url }) => url)).toEqual([
      'https://api.example.test/mc/api/claude-tokens',
      'https://api.example.test/mc/api/agent-profiles?archived=true',
    ]);
  });

  it('still lists the tokens when the agents can’t be read', async () => {
    const recording = new RecordingFetch((url) =>
      url.includes('agent-profiles')
        ? new Response(null, { status: 500 })
        : Response.json({ tokens: [token] }),
    );

    await expect(recording.client().list()).resolves.toEqual([
      { ...token, agentNames: null },
    ]);
  });

  it('fails the list when the tokens can’t be read', async () => {
    const recording = new RecordingFetch((url) =>
      url.includes('agent-profiles')
        ? Response.json({ profiles: [] })
        : Response.json({ code: 'CLAUDE_TOKENS_UNAVAILABLE' }, { status: 503 }),
    );

    await expect(recording.client().list()).rejects.toMatchObject({
      name: 'MissionControlError',
      code: 'CLAUDE_TOKENS_UNAVAILABLE',
    });
  });
});

describe('HttpClaudeTokens changes', () => {
  it.each([
    {
      name: 'adds a token',
      call: async (client: HttpClaudeTokens) =>
        client.add({ label: 'Laptop', token: fakeValue }),
      method: 'POST',
      path: 'api/claude-tokens',
      body: { label: 'Laptop', token: fakeValue },
    },
    {
      name: 'renames a token',
      call: async (client: HttpClaudeTokens) =>
        client.rename({ id: tokenId, label: 'Desk' }),
      method: 'PATCH',
      path: `api/claude-tokens/${tokenId}`,
      body: { label: 'Desk' },
    },
    {
      name: 'replaces a token’s value',
      call: async (client: HttpClaudeTokens) =>
        client.replaceValue({ id: tokenId, token: fakeValue }),
      method: 'PUT',
      path: `api/claude-tokens/${tokenId}/value`,
      body: { token: fakeValue },
    },
  ])('$name with credentials', async ({ call, method, path, body }) => {
    const recording = new RecordingFetch(() => Response.json(token));

    await call(recording.client());

    expect(recording.calls[0]?.url).toBe(`https://api.example.test/mc/${path}`);
    expect(recording.calls[0]?.init).toMatchObject({
      method,
      credentials: 'include',
      body: JSON.stringify(body),
    });
  });

  it('removes a token, accepting an empty answer', async () => {
    const recording = new RecordingFetch(
      () => new Response(null, { status: 204 }),
    );

    await recording.client().remove({ id: tokenId });

    expect(recording.calls[0]?.init).toMatchObject({ method: 'DELETE' });
  });

  it('rejects with Mission Control’s code', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ code: 'CLAUDE_TOKENS_UNAVAILABLE' }, { status: 503 }),
    );

    await expect(
      recording.client().add({ label: 'Laptop', token: fakeValue }),
    ).rejects.toMatchObject(
      new MissionControlError({
        path: 'api/claude-tokens',
        status: 503,
        code: 'CLAUDE_TOKENS_UNAVAILABLE',
        message: 'Mission Control answered api/claude-tokens with 503',
      }),
    );
  });
});
