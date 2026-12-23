import { describe, expect, it } from 'vitest';
import { ClaudeTokenChange } from '#lib/agent-profiles/claude-token-change.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

class Refusal {
  static async of(props: { status: number; code?: string }) {
    return ClaudeTokenChange.attempt(async () =>
      Promise.reject(
        new MissionControlError({ path: 'api/claude-tokens', ...props }),
      ),
    );
  }
}

describe('ClaudeTokenChange', () => {
  it('reports a change that went through', async () => {
    await expect(
      ClaudeTokenChange.attempt(async () => undefined),
    ).resolves.toEqual({ kind: 'saved' });
  });

  it('tells a server that can’t keep tokens from a failed change', async () => {
    await expect(
      Refusal.of({ status: 503, code: 'CLAUDE_TOKENS_UNAVAILABLE' }),
    ).resolves.toEqual({ kind: 'unavailable' });
    await expect(Refusal.of({ status: 503 })).resolves.toMatchObject({
      kind: 'problem',
    });
  });

  it.each([
    { status: 400, message: 'That isn’t a Claude token.' },
    { status: 401, message: 'Your session ended. Sign in again.' },
    { status: 500, message: 'Dash couldn’t save that. Try again.' },
  ])('words a $status refusal', async ({ status, message }) => {
    await expect(Refusal.of({ status })).resolves.toEqual({
      kind: 'problem',
      message,
    });
  });
});
