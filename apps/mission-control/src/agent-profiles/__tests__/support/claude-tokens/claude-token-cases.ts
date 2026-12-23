import { expect, it } from 'vitest';

import { agentProfileOwners } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

const { ada, grace } = agentProfileOwners;

export interface ClaudeTokenStore {
  tokens: ClaudeTokenRepository;
  /** Marks the token broken, as a run that was refused does. */
  breakToken(id: string): Promise<void>;
}

/** How tokens are stored: whose they are, what adding one again changes, and what removing one leaves. */
export class ClaudeTokenCases {
  static define(store: () => ClaudeTokenStore): void {
    ClaudeTokenCases.keepsEachOwnersApart(store);
    ClaudeTokenCases.replacesAValue(store);
    ClaudeTokenCases.removes(store);
  }

  private static async adas(tokens: ClaudeTokenRepository) {
    return tokens.create({
      id: crypto.randomUUID(),
      ownerUserId: ada,
      label: 'Laptop',
      sealedToken: 'sealed-first',
      lastFour: 'AAAA',
    });
  }

  private static keepsEachOwnersApart(store: () => ClaudeTokenStore): void {
    it('keeps a token from anyone but its owner', async () => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      const graces = { ownerUserId: grace, id };

      expect(await tokens.list({ ownerUserId: grace })).toEqual([]);
      expect(await tokens.get(graces)).toBeNull();
      expect(await tokens.rename({ ...graces, label: 'Mine' })).toBeNull();
      expect(
        await tokens.replaceValue({
          ...graces,
          sealedToken: 'sealed-other',
          lastFour: 'BBBB',
        }),
      ).toBeNull();
      expect(await tokens.remove(graces)).toBe(false);
      expect(await tokens.find({ id })).toMatchObject({
        label: 'Laptop',
        sealedToken: 'sealed-first',
      });
    });
  }

  private static replacesAValue(store: () => ClaudeTokenStore): void {
    it('clears that a token broke once its value is replaced', async () => {
      const { tokens, breakToken } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      await breakToken(id);

      const replaced = await tokens.replaceValue({
        ownerUserId: ada,
        id,
        sealedToken: 'sealed-second',
        lastFour: 'BBBB',
      });

      expect(replaced).toMatchObject({
        sealedToken: 'sealed-second',
        lastFour: 'BBBB',
        brokenAt: null,
        brokenReason: null,
      });
    });
  }

  private static removes(store: () => ClaudeTokenStore): void {
    it('removes a token', async () => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);

      expect(await tokens.remove({ ownerUserId: ada, id })).toBe(true);
      expect(await tokens.find({ id })).toBeNull();
    });
  }
}
