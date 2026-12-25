import { expect, it } from 'vitest';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

const { ada, grace } = agentProfilePeople;

export interface ClaudeTokenStore {
  tokens: ClaudeTokenRepository;
  /** Marks the token broken, as a run that was refused does. */
  breakToken(id: string): Promise<void>;
}

const reading = {
  rateLimitStatus: 'allowed_warning',
  fiveHourUtilization: 0.5,
  fiveHourResetsAt: new Date('2026-03-01T15:00:00Z'),
  observedAt: new Date('2026-03-01T12:00:00Z'),
} as const;

/** How tokens are stored: whose they are, what adding one again changes, which of a run's reports are kept, and what removing one leaves. */
export class ClaudeTokenCases {
  static define(store: () => ClaudeTokenStore): void {
    ClaudeTokenCases.keepsEachOwnersApart(store);
    ClaudeTokenCases.replacesAValue(store);
    ClaudeTokenCases.removes(store);
    ClaudeTokenCases.keepsTheNewestReading(store);
    ClaudeTokenCases.marksBroken(store);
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

  private static keepsTheNewestReading(store: () => ClaudeTokenStore): void {
    it('stores a first reading and replaces it with a newer one', async () => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      const newer = {
        rateLimitStatus: 'rejected',
        fiveHourResetsAt: null,
        observedAt: new Date('2026-03-01T13:00:00Z'),
      } as const;

      expect(await tokens.recordReading({ id, reading })).toMatchObject(
        reading,
      );
      expect(await tokens.recordReading({ id, reading: newer })).toMatchObject({
        ...newer,
        fiveHourUtilization: 0.5,
      });
    });

    it.each([
      ['as late', reading.observedAt],
      ['earlier', new Date('2026-03-01T11:00:00Z')],
    ])('ignores a reading observed %s', async (_name, observedAt) => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      await tokens.recordReading({ id, reading });

      const ignored = await tokens.recordReading({
        id,
        reading: { ...reading, fiveHourUtilization: 0.9, observedAt },
      });

      expect(ignored).toBeNull();
      expect(await tokens.find({ id })).toMatchObject(reading);
    });
  }

  private static marksBroken(store: () => ClaudeTokenStore): void {
    const refusal = { reason: 'refused', at: new Date() };

    it('marks a token broken, and answers null for no such token', async () => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      const run = { ...refusal, claimedAt: new Date() };

      expect(await tokens.markBroken({ id, ...run })).toMatchObject({
        brokenAt: refusal.at,
        brokenReason: 'refused',
      });
      expect(
        await tokens.markBroken({ id: crypto.randomUUID(), ...run }),
      ).toBeNull();
    });

    it('leaves a value added after the run was claimed', async () => {
      const { tokens } = store();
      const { id } = await ClaudeTokenCases.adas(tokens);
      const claimedAt = new Date(Date.now() - 60_000);
      await tokens.replaceValue({
        ownerUserId: ada,
        id,
        sealedToken: 'sealed-second',
        lastFour: 'BBBB',
      });

      expect(await tokens.markBroken({ id, ...refusal, claimedAt })).toBeNull();
      expect(await tokens.find({ id })).toMatchObject({ brokenAt: null });
      expect(
        await tokens.markBroken({
          id,
          ...refusal,
          claimedAt: new Date(Date.now() + 60_000),
        }),
      ).toMatchObject({ brokenAt: refusal.at });
    });
  }
}
