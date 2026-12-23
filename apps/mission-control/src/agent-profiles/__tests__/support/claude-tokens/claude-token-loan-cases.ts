import { expect, it } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfileOwners,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import {
  AgentProfileNotFoundError,
  ClaudeTokenNotFoundError,
} from '#src/agent-profiles/errors.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { ClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

const { ada, grace } = agentProfileOwners;

export interface ClaudeTokenLoanStores {
  profiles: AgentProfileRepository;
  tokens: ClaudeTokenRepository;
  loans: ClaudeTokenLoanRepository;
}

/** How loans are stored: what replacing them keeps, whose they may be, and what removing a token leaves. */
export class ClaudeTokenLoanCases {
  static define(stores: () => ClaudeTokenLoanStores): void {
    ClaudeTokenLoanCases.replaces(stores);
    ClaudeTokenLoanCases.refusesWhatIsNotTheOwners(stores);
    ClaudeTokenLoanCases.followsARemovedToken(stores);
  }

  /** A profile of Ada's, two tokens of hers and one of Grace's. */
  static async arrange({ profiles, tokens }: ClaudeTokenLoanStores) {
    const profile = await profiles.create(AgentProfileFixtures.adas('Scout'));
    const token = async (ownerUserId: string) =>
      (
        await tokens.create({
          id: crypto.randomUUID(),
          ownerUserId,
          label: 'Laptop',
          sealedToken: 'sealed',
          lastFour: 'AAAA',
        })
      ).id;
    return {
      agentProfileId: profile.id,
      first: await token(ada),
      second: await token(ada),
      graces: await token(grace),
    };
  }

  private static replaces(stores: () => ClaudeTokenLoanStores): void {
    it('replaces the tokens a profile was lent, and answers every one touched', async () => {
      const { loans } = stores();
      const { agentProfileId, first, second } =
        await ClaudeTokenLoanCases.arrange(stores());
      const replacement = { ownerUserId: ada, agentProfileId };

      await loans.replace({
        ...replacement,
        loans: [{ claudeTokenId: first, pinned: true }],
      });
      const touched = await loans.replace({
        ...replacement,
        loans: [{ claudeTokenId: second, pinned: true }],
      });

      expect(touched.toSorted()).toEqual([first, second].toSorted());
      expect(await loans.listFor({ claudeTokenIds: [first, second] })).toEqual(
        new Map([[second, [{ agentProfileId, pinned: true }]]]),
      );
    });
  }

  private static refusesWhatIsNotTheOwners(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it("changes nothing when a token or the profile is not the owner's", async () => {
      const { loans } = stores();
      const { agentProfileId, first, graces } =
        await ClaudeTokenLoanCases.arrange(stores());
      const kept = [{ claudeTokenId: first, pinned: false }];
      await loans.replace({ ownerUserId: ada, agentProfileId, loans: kept });

      await expect(
        loans.replace({
          ownerUserId: ada,
          agentProfileId,
          loans: [{ claudeTokenId: graces, pinned: false }],
        }),
      ).rejects.toThrow(ClaudeTokenNotFoundError);
      await expect(
        loans.replace({
          ownerUserId: grace,
          agentProfileId,
          loans: [{ claudeTokenId: graces, pinned: false }],
        }),
      ).rejects.toThrow(AgentProfileNotFoundError);
      expect(await loans.listFor({ claudeTokenIds: [first, graces] })).toEqual(
        new Map([[first, [{ agentProfileId, pinned: false }]]]),
      );
    });
  }

  private static followsARemovedToken(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it('drops the loans of a removed token', async () => {
      const { tokens, loans } = stores();
      const { agentProfileId, first } =
        await ClaudeTokenLoanCases.arrange(stores());
      await loans.replace({
        ownerUserId: ada,
        agentProfileId,
        loans: [{ claudeTokenId: first, pinned: true }],
      });

      await tokens.remove({ ownerUserId: ada, id: first });

      expect(await loans.listFor({ claudeTokenIds: [first] })).toEqual(
        new Map(),
      );
    });
  }
}
