import { z } from 'zod';

import type {
  ClaudeTokenKey,
  ClaudeTokenRepository,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

const storedClaudeTokenLabelsPropsSchema = z.object({
  tokens: z.custom<Pick<ClaudeTokenRepository, 'get'>>(),
});

/**
 * What a person calls their Claude tokens. It answers the label alone, so that nothing else held
 * about a token reaches a caller. `null` for no such token or another person's.
 */
export interface ClaudeTokenLabels {
  labelOf(key: ClaudeTokenKey): Promise<string | null>;
}

export class StoredClaudeTokenLabels implements ClaudeTokenLabels {
  private readonly tokens: Pick<ClaudeTokenRepository, 'get'>;

  constructor(props: z.input<typeof storedClaudeTokenLabelsPropsSchema>) {
    this.tokens = storedClaudeTokenLabelsPropsSchema.parse(props).tokens;
  }

  async labelOf(key: ClaudeTokenKey): Promise<string | null> {
    const token = await this.tokens.get(key);
    return token?.label ?? null;
  }
}
