import { describe, expect, it, vi } from 'vitest';
import { ClaudeTokenChange } from '#lib/agent-profiles/claude-token-change.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

class Refusal {
  static change(props: { status: number; code?: string }) {
    return async () =>
      Promise.reject(
        new MissionControlError({ path: 'api/claude-tokens', ...props }),
      );
  }
}

const saveFailed = 'Dash couldn’t save that. Try again.';
const notAToken = 'That isn’t a Claude token.';
const sessionEnded = 'Your session ended. Sign in again.';

describe('ClaudeTokenChange', () => {
  it('reports a change that went through', async () => {
    await expect(
      ClaudeTokenChange.replace(async () => undefined),
    ).resolves.toEqual({ kind: 'saved' });
  });

  it('tells a server that can’t keep tokens from a failed change', async () => {
    await expect(
      ClaudeTokenChange.replace(
        Refusal.change({ status: 503, code: 'CLAUDE_TOKENS_UNAVAILABLE' }),
      ),
    ).resolves.toEqual({ kind: 'unavailable' });
    await expect(
      ClaudeTokenChange.replace(Refusal.change({ status: 503 })),
    ).resolves.toMatchObject({ kind: 'problem' });
  });

  it.each([
    { status: 400, problem: { message: notAToken, field: 'token' } },
    { status: 401, problem: { message: sessionEnded } },
    { status: 500, problem: { message: saveFailed } },
  ])(
    'words a $status refusal of a token’s value',
    async ({ status, problem }) => {
      const change = Refusal.change({ status });
      const outcome = { kind: 'problem', ...problem };

      await expect(
        ClaudeTokenChange.add('Laptop', change),
      ).resolves.toStrictEqual(outcome);
      await expect(ClaudeTokenChange.replace(change)).resolves.toStrictEqual(
        outcome,
      );
    },
  );
});

describe('ClaudeTokenChange labels and removals', () => {
  it('asks for a label, without sending a blank one', async () => {
    const change = vi.fn(async () => undefined);
    const problem = {
      kind: 'problem',
      message: 'Enter a label.',
      field: 'label',
    };

    await expect(ClaudeTokenChange.add('  ', change)).resolves.toEqual(problem);
    await expect(ClaudeTokenChange.rename('  ', change)).resolves.toEqual(
      problem,
    );
    expect(change).not.toHaveBeenCalled();
  });

  it('doesn’t blame a refused rename on the token', async () => {
    await expect(
      ClaudeTokenChange.rename('Desk', Refusal.change({ status: 400 })),
    ).resolves.toStrictEqual({ kind: 'problem', message: saveFailed });
  });

  it.each([400, 404, 500])(
    'words a %s refusal of a removal as one',
    async (status) => {
      await expect(
        ClaudeTokenChange.remove(Refusal.change({ status })),
      ).resolves.toEqual({
        kind: 'problem',
        message: 'Dash couldn’t remove that. Try again.',
      });
    },
  );
});
