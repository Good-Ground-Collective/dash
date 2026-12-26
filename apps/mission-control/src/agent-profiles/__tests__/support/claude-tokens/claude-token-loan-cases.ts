import { expect, it } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import {
  AgentProfileNotFoundError,
  ClaudeTokenNotFoundError,
} from '#src/agent-profiles/errors.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { ClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace } = agentProfilePeople;

export interface ClaudeTokenLoanStores {
  profiles: AgentProfileRepository;
  tokens: ClaudeTokenRepository;
  loans: ClaudeTokenLoanRepository;
  /** Takes the person out of the founding workspace. Ada and Grace start as its members. */
  leave(userId: string): Promise<void>;
  /** Makes the person a member of the other workspace too. */
  joinOther(userId: string): Promise<void>;
}

const adas = { workspaceId: foundingWorkspaceId, lenderUserId: ada };
const graces = { workspaceId: foundingWorkspaceId, lenderUserId: grace };

/** How loans are stored: what replacing them keeps, whose they may be, and what removing a token leaves. */
export class ClaudeTokenLoanCases {
  static define(stores: () => ClaudeTokenLoanStores): void {
    ClaudeTokenLoanCases.replaces(stores);
    ClaudeTokenLoanCases.keepsEachLendersApart(stores);
    ClaudeTokenLoanCases.refusesWhatIsNotTheLenders(stores);
    ClaudeTokenLoanCases.staysInTheWorkspace(stores);
    ClaudeTokenLoanCases.listsOneWorkspace(stores);
    ClaudeTokenLoanCases.forgetsALenderWhoLeft(stores);
    ClaudeTokenLoanCases.followsARemovedToken(stores);
  }

  /** A profile of Ada's, two tokens of hers and one of Grace's. */
  static async arrange({
    profiles,
    tokens,
  }: Pick<ClaudeTokenLoanStores, 'profiles' | 'tokens'>) {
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
      const replacement = { ...adas, agentProfileId };

      await loans.replace({
        ...replacement,
        loans: [{ claudeTokenId: first, pinned: true }],
      });
      const touched = await loans.replace({
        ...replacement,
        loans: [{ claudeTokenId: second, pinned: true }],
      });

      expect(touched.toSorted()).toEqual([first, second].toSorted());
      expect(
        await loans.listFor({
          claudeTokenIds: [first, second],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(new Map([[second, [{ agentProfileId, pinned: true }]]]));
    });
  }

  private static keepsEachLendersApart(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it("lets each lender pin one on a colleague's agent, and replacing theirs keeps the other's", async () => {
      const { loans } = stores();
      const arranged = await ClaudeTokenLoanCases.arrange(stores());
      const { agentProfileId, first, second } = arranged;
      await loans.replace({
        ...adas,
        agentProfileId,
        loans: [{ claudeTokenId: first, pinned: true }],
      });
      await loans.replace({
        ...graces,
        agentProfileId,
        loans: [{ claudeTokenId: arranged.graces, pinned: true }],
      });

      const touched = await loans.replace({
        ...adas,
        agentProfileId,
        loans: [{ claudeTokenId: second, pinned: true }],
      });
      await loans.replace({ ...adas, agentProfileId, loans: [] });

      expect(touched.toSorted()).toEqual([first, second].toSorted());
      expect(
        await loans.listFor({
          claudeTokenIds: [first, second, arranged.graces],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(
        new Map([[arranged.graces, [{ agentProfileId, pinned: true }]]]),
      );
    });
  }

  private static refusesWhatIsNotTheLenders(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it("changes nothing when a token is not the lender's", async () => {
      const { loans } = stores();
      const arranged = await ClaudeTokenLoanCases.arrange(stores());
      const { agentProfileId, first } = arranged;
      const kept = [{ claudeTokenId: first, pinned: false }];
      await loans.replace({ ...adas, agentProfileId, loans: kept });

      await expect(
        loans.replace({
          ...adas,
          agentProfileId,
          loans: [{ claudeTokenId: arranged.graces, pinned: false }],
        }),
      ).rejects.toThrow(ClaudeTokenNotFoundError);
      expect(
        await loans.listFor({
          claudeTokenIds: [first, arranged.graces],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(new Map([[first, [{ agentProfileId, pinned: false }]]]));
    });
  }

  private static staysInTheWorkspace(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it.each([
      ['a workspace the lender is not in', otherAgentWorkspaceId],
      ['their own workspace, for another’s agent', foundingWorkspaceId],
    ])('refuses to lend into %s', async (_name, workspaceId) => {
      const { loans, profiles } = stores();
      const { first } = await ClaudeTokenLoanCases.arrange(stores());
      const elsewhere = await profiles.create({
        ...AgentProfileFixtures.adas('Elsewhere'),
        workspaceId: otherAgentWorkspaceId,
      });

      await expect(
        loans.replace({
          workspaceId,
          lenderUserId: ada,
          agentProfileId: elsewhere.id,
          loans: [{ claudeTokenId: first, pinned: false }],
        }),
      ).rejects.toThrow(AgentProfileNotFoundError);
      expect(
        await loans.listFor({
          claudeTokenIds: [first],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(new Map());
    });
  }

  private static listsOneWorkspace(stores: () => ClaudeTokenLoanStores): void {
    it('lists only the loans into the workspace asked about', async () => {
      const { loans, profiles, joinOther } = stores();
      const arranged = await ClaudeTokenLoanCases.arrange(stores());
      const { agentProfileId, first } = arranged;
      await joinOther(ada);
      const elsewhere = await profiles.create({
        ...AgentProfileFixtures.adas('Elsewhere'),
        workspaceId: otherAgentWorkspaceId,
      });
      const lent = [{ claudeTokenId: first, pinned: false }];
      await loans.replace({ ...adas, agentProfileId, loans: lent });
      await loans.replace({
        workspaceId: otherAgentWorkspaceId,
        lenderUserId: ada,
        agentProfileId: elsewhere.id,
        loans: lent,
      });

      const listed = async (workspaceId: string) =>
        loans.listFor({ claudeTokenIds: [first], workspaceId });

      expect(await listed(foundingWorkspaceId)).toEqual(
        new Map([[first, [{ agentProfileId, pinned: false }]]]),
      );
      expect(await listed(otherAgentWorkspaceId)).toEqual(
        new Map([[first, [{ agentProfileId: elsewhere.id, pinned: false }]]]),
      );
    });
  }

  private static forgetsALenderWhoLeft(
    stores: () => ClaudeTokenLoanStores,
  ): void {
    it('refuses a lender who left and stops listing their loans, not a colleague’s', async () => {
      const { loans, leave } = stores();
      const arranged = await ClaudeTokenLoanCases.arrange(stores());
      const { agentProfileId, first } = arranged;
      const theirs = [{ claudeTokenId: first, pinned: true }];
      await loans.replace({ ...adas, agentProfileId, loans: theirs });
      await loans.replace({
        ...graces,
        agentProfileId,
        loans: [{ claudeTokenId: arranged.graces, pinned: false }],
      });

      await leave(ada);

      await expect(
        loans.replace({ ...adas, agentProfileId, loans: theirs }),
      ).rejects.toThrow(AgentProfileNotFoundError);
      expect(
        await loans.listFor({
          claudeTokenIds: [first, arranged.graces],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(
        new Map([[arranged.graces, [{ agentProfileId, pinned: false }]]]),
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
        ...adas,
        agentProfileId,
        loans: [{ claudeTokenId: first, pinned: true }],
      });

      await tokens.remove({ ownerUserId: ada, id: first });

      expect(
        await loans.listFor({
          claudeTokenIds: [first],
          workspaceId: foundingWorkspaceId,
        }),
      ).toEqual(new Map());
    });
  }
}
