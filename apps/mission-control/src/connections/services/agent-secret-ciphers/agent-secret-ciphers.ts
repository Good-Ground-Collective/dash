import { z } from 'zod';

import {
  AesGcmTokenCipher,
  type TokenCipher,
} from '#src/connections/services/token-cipher/token-cipher.ts';

const agentSecretCiphersPropsSchema = z.object({
  secrets: z.object({
    agentAppKeySecret: z.string().nullable(),
    claudeTokenSecret: z.string().nullable(),
  }),
});

/** The ciphers that seal what agents work with. Each is null when its secret is unset, which turns that kind of secret off. */
export class AgentSecretCiphers {
  /** Seals the private keys of agent GitHub Apps. */
  readonly appKeys: TokenCipher | null;
  /** Seals the Claude tokens engineers add. */
  readonly claudeTokens: TokenCipher | null;

  constructor(props: z.input<typeof agentSecretCiphersPropsSchema>) {
    const { secrets } = agentSecretCiphersPropsSchema.parse(props);
    const { agentAppKeySecret, claudeTokenSecret } = secrets;
    this.appKeys =
      agentAppKeySecret === null
        ? null
        : new AesGcmTokenCipher({ secret: agentAppKeySecret });
    this.claudeTokens =
      claudeTokenSecret === null
        ? null
        : new AesGcmTokenCipher({ secret: claudeTokenSecret });
  }
}
