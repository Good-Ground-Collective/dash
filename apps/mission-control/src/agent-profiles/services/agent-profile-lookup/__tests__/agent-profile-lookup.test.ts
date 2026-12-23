import { describe, expect, it, vi } from 'vitest';

import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';

import type { AgentProfile } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';

const profile: AgentProfile = {
  id: '00000000-0000-4000-8000-0000000000a1',
  ownerUserId: '00000000-0000-4000-8000-0000000000e0',
  name: 'Researcher',
  persona: 'Reads before answering.',
  personaEnabled: true,
  plugins: [],
  archivedAt: null,
  createdAt: new Date('2026-03-01T10:00:00.000Z'),
  updatedAt: new Date('2026-03-01T10:00:00.000Z'),
};

const lookup = new RepositoryAgentProfileLookup({
  profiles: {
    listNames: async () => [],
    get: async (key) =>
      key.ownerUserId === profile.ownerUserId && key.id === profile.id
        ? { ...profile, archivedAt: profile.createdAt }
        : null,
  },
  assignments: {
    listFor: async () =>
      new Map([
        [
          profile.id,
          [{ benchId: 'desk', benchName: 'desk-bench', isDefault: true }],
        ],
      ]),
  },
});

describe('RepositoryAgentProfileLookup', () => {
  it("answers the owner's agent with whether it is archived and where it may run", async () => {
    await expect(
      lookup.forOwner({
        ownerUserId: profile.ownerUserId,
        agentProfileId: profile.id,
      }),
    ).resolves.toEqual({
      id: profile.id,
      name: 'Researcher',
      archived: true,
      benches: [{ benchId: 'desk', isDefault: true }],
    });
  });

  it("answers nothing for another person's agent", async () => {
    await expect(
      lookup.forOwner({
        ownerUserId: '00000000-0000-4000-8000-0000000000e1',
        agentProfileId: profile.id,
      }),
    ).resolves.toBeNull();
  });
});

describe('RepositoryAgentProfileLookup names', () => {
  it("names the owner's agents, archived ones included, and leaves out another person's", async () => {
    const profiles = new InMemoryAgentProfiles();
    const listFor = vi.fn(async () => new Map());
    const named = new RepositoryAgentProfileLookup({
      profiles,
      assignments: { listFor },
    });
    const created = { persona: '', personaEnabled: true, plugins: [] };
    const mine = await profiles.create({
      ...created,
      ownerUserId: profile.ownerUserId,
      name: 'Scout',
    });
    const theirs = await profiles.create({
      ...created,
      ownerUserId: '00000000-0000-4000-8000-0000000000e1',
      name: 'Fixer',
    });
    await profiles.setArchived({
      ownerUserId: profile.ownerUserId,
      id: mine.id,
      archived: true,
    });

    const names = await named.namesFor({
      ownerUserId: profile.ownerUserId,
      agentProfileIds: [mine.id, theirs.id],
    });

    expect([...names]).toEqual([[mine.id, 'Scout']]);
    expect(listFor).not.toHaveBeenCalled();
  });
});
