import { z } from 'zod';

import { SealedTokenError } from '#src/connections/errors.ts';
import {
  AesGcmTokenCipher,
  type TokenCipher,
} from '#src/connections/services/token-cipher/token-cipher.ts';

/** Keeps the app's login sealed to its install. */
export interface JiraAppLoginSeal {
  seal(props: { installationId: string; login: string }): string;
  /** Null when the sealed login no longer opens, as after the Jira token secret changed. */
  open(props: { installationId: string; sealed: string }): string | null;
}

const jiraAppLoginSealPropsSchema = z.object({
  tokenSecret: z.string().min(32).describe('The Jira token secret.'),
});

export class AesGcmJiraAppLoginSeal implements JiraAppLoginSeal {
  private readonly cipher: TokenCipher;

  constructor(props: z.input<typeof jiraAppLoginSealPropsSchema>) {
    const { tokenSecret } = jiraAppLoginSealPropsSchema.parse(props);
    this.cipher = new AesGcmTokenCipher({ secret: tokenSecret });
  }

  seal(props: { installationId: string; login: string }): string {
    return this.cipher.seal({
      plaintext: props.login,
      context: this.context(props.installationId),
    });
  }

  open(props: { installationId: string; sealed: string }): string | null {
    try {
      return this.cipher.open({
        sealed: props.sealed,
        context: this.context(props.installationId),
      });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private context(installationId: string): string {
    return `${installationId}:jira-app`;
  }
}
