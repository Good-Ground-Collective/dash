import { expect, it } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentProfileNameTakenError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { foundingWorkspaceId as workspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { grace } = agentProfilePeople;

/** How agent profiles are stored: which workspace they are in, which names they may take, and what editing and archiving keep. */
export class AgentProfileCases {
  static define(profiles: () => AgentProfileRepository): void {
    AgentProfileCases.storesAndEdits(profiles);
    AgentProfileCases.keepsNamesUniquePerWorkspace(profiles);
    AgentProfileCases.allowsTheSameNameInTwoWorkspaces(profiles);
    AgentProfileCases.archives(profiles);
    AgentProfileCases.hidesAnotherWorkspacesProfile(profiles);
    AgentProfileCases.namesTheWorkspacesProfiles(profiles);
  }

  private static storesAndEdits(profiles: () => AgentProfileRepository): void {
    it('stores a profile and replaces only what an edit names', async () => {
      const created = await profiles().create(
        AgentProfileFixtures.adas('Scout'),
      );
      expect(created).toMatchObject({
        persona: '',
        personaEnabled: true,
        plugins: [],
        archivedAt: null,
      });

      await profiles().update({
        workspaceId,
        id: created.id,
        changes: { persona: 'Terse.', plugins: ['rules@market'] },
      });
      await profiles().update({
        workspaceId,
        id: created.id,
        changes: { personaEnabled: false },
      });

      expect(
        await profiles().get({ workspaceId, id: created.id }),
      ).toMatchObject({
        name: 'Scout',
        persona: 'Terse.',
        personaEnabled: false,
        plugins: ['rules@market'],
      });
    });
  }

  private static keepsNamesUniquePerWorkspace(
    profiles: () => AgentProfileRepository,
  ): void {
    it('holds a name once per workspace whatever its letter case and whoever creates it', async () => {
      await profiles().create(AgentProfileFixtures.adas('Scout'));
      const other = await profiles().create(AgentProfileFixtures.adas('Fixer'));

      await expect(
        profiles().create(AgentProfileFixtures.adas('SCOUT')),
      ).rejects.toThrow(AgentProfileNameTakenError);
      await expect(
        profiles().create({
          ...AgentProfileFixtures.adas('scout'),
          ownerUserId: grace,
        }),
      ).rejects.toThrow(AgentProfileNameTakenError);
      await expect(
        profiles().update({
          workspaceId,
          id: other.id,
          changes: { name: 'scout' },
        }),
      ).rejects.toThrow(AgentProfileNameTakenError);
      await profiles().update({
        workspaceId,
        id: other.id,
        changes: { name: 'FIXER' },
      });

      const listed = await profiles().list({
        workspaceId,
        includeArchived: false,
      });
      expect(listed.map(({ name }) => name)).toEqual(['Scout', 'FIXER']);
    });
  }

  private static allowsTheSameNameInTwoWorkspaces(
    profiles: () => AgentProfileRepository,
  ): void {
    it('takes the same name in two workspaces', async () => {
      const here = await profiles().create(AgentProfileFixtures.adas('Scout'));

      const there = await profiles().create({
        ...AgentProfileFixtures.adas('Scout'),
        workspaceId: otherAgentWorkspaceId,
      });

      await expect(
        profiles().list({ workspaceId, includeArchived: true }),
      ).resolves.toMatchObject([{ id: here.id }]);
      await expect(
        profiles().list({
          workspaceId: otherAgentWorkspaceId,
          includeArchived: true,
        }),
      ).resolves.toMatchObject([{ id: there.id }]);
    });
  }

  private static archives(profiles: () => AgentProfileRepository): void {
    it('lists an archived profile only when asked, and keeps when it was first archived', async () => {
      const { id } = await profiles().create(
        AgentProfileFixtures.adas('Scout'),
      );
      const key = { workspaceId, id };

      const archived = await profiles().setArchived({
        ...key,
        archived: true,
      });
      const again = await profiles().setArchived({ ...key, archived: true });

      expect(archived?.archivedAt).toBeInstanceOf(Date);
      expect(again?.archivedAt).toEqual(archived?.archivedAt);
      expect(
        await profiles().list({ workspaceId, includeArchived: false }),
      ).toEqual([]);
      expect(
        await profiles().list({ workspaceId, includeArchived: true }),
      ).toMatchObject([{ id }]);

      await profiles().setArchived({ ...key, archived: false });
      expect(
        await profiles().list({ workspaceId, includeArchived: false }),
      ).toMatchObject([{ id, archivedAt: null }]);
    });
  }

  private static hidesAnotherWorkspacesProfile(
    profiles: () => AgentProfileRepository,
  ): void {
    it('neither shows nor changes another workspace’s profile', async () => {
      const { id } = await profiles().create(
        AgentProfileFixtures.adas('Scout'),
      );
      const key = { workspaceId: otherAgentWorkspaceId, id };

      expect(await profiles().get(key)).toBeNull();
      expect(
        await profiles().update({ ...key, changes: { name: 'Mine' } }),
      ).toBeNull();
      expect(
        await profiles().setArchived({ ...key, archived: true }),
      ).toBeNull();
      expect(
        await profiles().list({
          workspaceId: otherAgentWorkspaceId,
          includeArchived: true,
        }),
      ).toEqual([]);
      expect(await profiles().get({ workspaceId, id })).toMatchObject({
        name: 'Scout',
        archivedAt: null,
      });
    });
  }

  private static namesTheWorkspacesProfiles(
    profiles: () => AgentProfileRepository,
  ): void {
    it("names the workspace's asked-for profiles, archived ones included, and no other workspace's", async () => {
      const here = await profiles().create(AgentProfileFixtures.adas('Scout'));
      await profiles().create(AgentProfileFixtures.adas('Unasked'));
      const elsewhere = await profiles().create({
        ...AgentProfileFixtures.adas('Fixer'),
        workspaceId: otherAgentWorkspaceId,
      });
      await profiles().setArchived({
        workspaceId,
        id: here.id,
        archived: true,
      });

      await expect(
        profiles().listNames({ workspaceId, ids: [here.id, elsewhere.id] }),
      ).resolves.toEqual([{ id: here.id, name: 'Scout' }]);
    });
  }
}
