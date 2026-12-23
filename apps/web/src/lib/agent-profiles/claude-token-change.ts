import { claudeTokensUnavailableCode } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/**
 * What changing a Claude token gave. `problem` is a message to show beside the control, with
 * `field` naming the input that's wrong (none when neither is, as with an ended session), and
 * `unavailable` means the server can't keep tokens.
 */
export type ClaudeTokenOutcome =
  | { kind: 'saved' }
  | { kind: 'problem'; message: string; field?: 'label' | 'token' }
  | { kind: 'unavailable' };

interface RefusalWording {
  failed: string;
  invalid?: string;
}

const saveWording = { failed: 'Dash couldn’t save that. Try again.' };
const valueWording = { ...saveWording, invalid: 'That isn’t a Claude token.' };
const removalWording = { failed: 'Dash couldn’t remove that. Try again.' };

/** One change to the person's Claude tokens, with its refusal put into words. */
export class ClaudeTokenChange {
  static async add<T>(
    label: string,
    change: () => Promise<T>,
  ): Promise<ClaudeTokenOutcome> {
    return (
      ClaudeTokenChange.blankLabel(label) ??
      ClaudeTokenChange.attempt(change, valueWording)
    );
  }

  static async rename<T>(
    label: string,
    change: () => Promise<T>,
  ): Promise<ClaudeTokenOutcome> {
    return (
      ClaudeTokenChange.blankLabel(label) ??
      ClaudeTokenChange.attempt(change, saveWording)
    );
  }

  static async replace<T>(
    change: () => Promise<T>,
  ): Promise<ClaudeTokenOutcome> {
    return ClaudeTokenChange.attempt(change, valueWording);
  }

  static async remove<T>(
    change: () => Promise<T>,
  ): Promise<ClaudeTokenOutcome> {
    return ClaudeTokenChange.attempt(change, removalWording);
  }

  private static blankLabel(label: string): ClaudeTokenOutcome | null {
    return label.trim() === ''
      ? { kind: 'problem', message: 'Enter a label.', field: 'label' }
      : null;
  }

  private static async attempt<T>(
    change: () => Promise<T>,
    wording: RefusalWording,
  ): Promise<ClaudeTokenOutcome> {
    try {
      await change();
      return { kind: 'saved' };
    } catch (cause) {
      return ClaudeTokenChange.refusal(cause, wording);
    }
  }

  private static refusal(
    cause: unknown,
    wording: RefusalWording,
  ): ClaudeTokenOutcome {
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
    if (error?.status === 400 && wording.invalid !== undefined) {
      return { kind: 'problem', message: wording.invalid, field: 'token' };
    }
    return { kind: 'problem', message: wording.failed };
  }
}
