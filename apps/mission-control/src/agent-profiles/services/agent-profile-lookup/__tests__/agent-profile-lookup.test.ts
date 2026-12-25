import { describe, expect, it, vi } from 'vitest';

import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';

import type { AgentProfile } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';

const profile: AgentProfile = {
  id: '00000000-0000-4000-8000-0000000000a1',
  ownerUserId: '00000000-0000-4000-8000-0000000000e0',
  workspaceId: '00000000-0000-4000-8000-0000000000b0',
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
      key.workspaceId === profile.workspaceId && key.id === profile.id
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
  it("answers the workspace's agent with whether it is archived and where it may run", async () => {
    await expect(
      lookup.forWorkspace({
        workspaceId: profile.workspaceId,
        agentProfileId: profile.id,
      }),
    ).resolves.toEqual({
      id: profile.id,
      name: 'Researcher',
      archived: true,
      benches: [{ benchId: 'desk', isDefault: true }],
    });
  });

  it("answers nothing for another workspace's agent", async () => {
    await expect(
      lookup.forWorkspace({
        workspaceId: '00000000-0000-4000-8000-0000000000b1',
        agentProfileId: profile.id,
      }),
    ).resolves.toBeNull();
  });
});

describe('RepositoryAgentProfileLookup names', () => {
  it("names the workspace's agents, archived ones included, and leaves out another workspace's", async () => {
    const profiles = new InMemoryAgentProfiles();
    const listFor = vi.fn(async () => new Map());
    const named = new RepositoryAgentProfileLookup({
      profiles,
      assignments: { listFor },
    });
    const created = { persona: '', personaEnabled: true, plugins: [] };
    const mine = await profiles.create({
      ...created,
      workspaceId: profile.workspaceId,
      ownerUserId: profile.ownerUserId,
      name: 'Scout',
    });
    const theirs = await profiles.create({
      ...created,
      workspaceId: '00000000-0000-4000-8000-0000000000b1',
      ownerUserId: profile.ownerUserId,
      name: 'Fixer',
    });
    await profiles.setArchived({
      workspaceId: profile.workspaceId,
      id: mine.id,
      archived: true,
    });

    const names = await named.namesFor({
      workspaceId: profile.workspaceId,
      agentProfileIds: [mine.id, theirs.id],
    });

    expect([...names]).toEqual([[mine.id, 'Scout']]);
    expect(listFor).not.toHaveBeenCalled();
  });
});
