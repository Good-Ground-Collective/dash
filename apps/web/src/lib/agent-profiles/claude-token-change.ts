import { claudeTokensUnavailableCode } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/**
 * What changing a Claude token gave. `problem` is a message to show beside the control, and
 * `unavailable` means the server can't keep tokens.
 */
export type ClaudeTokenOutcome =
  | { kind: 'saved' }
  | { kind: 'problem'; message: string }
  | { kind: 'unavailable' };

/** One change to the person's Claude tokens, with its refusal put into words. */
export class ClaudeTokenChange {
  static async attempt<T>(
    change: () => Promise<T>,
  ): Promise<ClaudeTokenOutcome> {
    try {
      await change();
      return { kind: 'saved' };
    } catch (cause) {
      return ClaudeTokenChange.refusal(cause);
    }
  }

  private static refusal(cause: unknown): ClaudeTokenOutcome {
    const error = cause instanceof MissionControlError ? cause : null;
    if (error?.code === claudeTokensUnavailableCode) {
      return { kind: 'unavailable' };
    }
    if (error?.status === 401) {
      return {
        kind: 'problem',
        message: 'Your session ended. Sign in again.',
      };
    }
    if (error?.status === 400) {
      return { kind: 'problem', message: 'That isn’t a Claude token.' };
    }
    return { kind: 'problem', message: 'Dash couldn’t save that. Try again.' };
  }
}
