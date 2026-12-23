import { describe, expect, it, vi } from 'vitest';
import { MissionControlClaudeTokensLoader } from '#lib/server/agents/claude-tokens-loader.ts';

const viewer = {
  id: 'ada',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
};

class Visit {
  static load(props: { signedIn: boolean; answer: () => Response }) {
    const loader = new MissionControlClaudeTokensLoader({
      apiBaseUrl: 'https://api.example.test',
    });
    return loader.page({
      parent: async () => ({
        viewer: props.signedIn ? viewer : null,
        recoveryCodes: null,
      }),
      fetch: async () => props.answer(),
    });
  }
}

describe('MissionControlClaudeTokensLoader', () => {
  it('sends a signed-out visitor to sign in', async () => {
    await expect(
      Visit.load({ signedIn: false, answer: () => Response.json({}) }),
    ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
  });

  it('says when the server can’t keep tokens', async () => {
    await expect(
      Visit.load({
        signedIn: true,
        answer: () =>
          Response.json({ code: 'CLAUDE_TOKENS_UNAVAILABLE' }, { status: 503 }),
      }),
    ).resolves.toEqual({ claudeTokens: { status: 'unavailable' } });
  });

  it('keeps the page when Mission Control doesn’t list them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      Visit.load({
        signedIn: true,
        answer: () => new Response(null, { status: 500 }),
      }),
    ).resolves.toEqual({ claudeTokens: { status: 'failed' } });
  });
});
