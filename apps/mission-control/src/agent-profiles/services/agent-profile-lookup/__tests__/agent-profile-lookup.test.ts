import { describe, expect, it } from 'vitest';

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
