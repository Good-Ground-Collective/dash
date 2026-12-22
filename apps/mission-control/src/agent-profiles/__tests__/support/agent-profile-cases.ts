import { expect, it } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfileOwners,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentProfileNameTakenError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';

const { ada, grace } = agentProfileOwners;

/** How agent profiles are stored: whose they are, which names they may take, and what editing and archiving keep. */
export class AgentProfileCases {
  static define(profiles: () => AgentProfileRepository): void {
    AgentProfileCases.storesAndEdits(profiles);
    AgentProfileCases.keepsNamesUniquePerOwner(profiles);
    AgentProfileCases.archives(profiles);
    AgentProfileCases.hidesAnotherPersonsProfile(profiles);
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
        ownerUserId: ada,
        id: created.id,
        changes: { persona: 'Terse.', plugins: ['rules@market'] },
      });
      await profiles().update({
        ownerUserId: ada,
        id: created.id,
        changes: { personaEnabled: false },
      });

      expect(
        await profiles().get({ ownerUserId: ada, id: created.id }),
      ).toMatchObject({
        name: 'Scout',
        persona: 'Terse.',
        personaEnabled: false,
        plugins: ['rules@market'],
      });
    });
  }

  private static keepsNamesUniquePerOwner(
    profiles: () => AgentProfileRepository,
  ): void {
    it('holds a name once per owner whatever its letter case', async () => {
      await profiles().create(AgentProfileFixtures.adas('Scout'));
      const other = await profiles().create(AgentProfileFixtures.adas('Fixer'));

      await expect(
        profiles().create(AgentProfileFixtures.adas('SCOUT')),
      ).rejects.toThrow(AgentProfileNameTakenError);
      await expect(
        profiles().update({
          ownerUserId: ada,
          id: other.id,
          changes: { name: 'scout' },
        }),
      ).rejects.toThrow(AgentProfileNameTakenError);
      await profiles().update({
        ownerUserId: ada,
        id: other.id,
        changes: { name: 'FIXER' },
      });
      await profiles().create({
        ...AgentProfileFixtures.adas('Scout'),
        ownerUserId: grace,
      });

      const listed = await profiles().list({
        ownerUserId: ada,
        includeArchived: false,
      });
      expect(listed.map(({ name }) => name)).toEqual(['Scout', 'FIXER']);
    });
  }

  private static archives(profiles: () => AgentProfileRepository): void {
    it('lists an archived profile only when asked, and keeps when it was first archived', async () => {
      const { id } = await profiles().create(
        AgentProfileFixtures.adas('Scout'),
      );
      const key = { ownerUserId: ada, id };

      const archived = await profiles().setArchived({
        ...key,
        archived: true,
      });
      const again = await profiles().setArchived({ ...key, archived: true });

      expect(archived?.archivedAt).toBeInstanceOf(Date);
      expect(again?.archivedAt).toEqual(archived?.archivedAt);
      expect(
        await profiles().list({ ownerUserId: ada, includeArchived: false }),
      ).toEqual([]);
      expect(
        await profiles().list({ ownerUserId: ada, includeArchived: true }),
      ).toMatchObject([{ id }]);

      await profiles().setArchived({ ...key, archived: false });
      expect(
        await profiles().list({ ownerUserId: ada, includeArchived: false }),
      ).toMatchObject([{ id, archivedAt: null }]);
    });
  }

  private static hidesAnotherPersonsProfile(
    profiles: () => AgentProfileRepository,
  ): void {
    it('neither shows nor changes another person’s profile', async () => {
      const { id } = await profiles().create(
        AgentProfileFixtures.adas('Scout'),
      );
      const key = { ownerUserId: grace, id };

      expect(await profiles().get(key)).toBeNull();
      expect(
        await profiles().update({ ...key, changes: { name: 'Mine' } }),
      ).toBeNull();
      expect(
        await profiles().setArchived({ ...key, archived: true }),
      ).toBeNull();
      expect(
        await profiles().list({ ownerUserId: grace, includeArchived: true }),
      ).toEqual([]);
      expect(await profiles().get({ ownerUserId: ada, id })).toMatchObject({
        name: 'Scout',
        archivedAt: null,
      });
    });
  }
}
