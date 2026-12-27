import { describe, expect, it, vi } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { RecordedRevokedRuns } from '#src/agent-profiles/__tests__/support/revocation/recorded-revoked-runs.ts';
import { StoredWorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('StoredWorkspaceAgentProfiles.assignBenches', () => {
  it('refuses another workspace’s bench before asking for any write', async () => {
    const profiles = new InMemoryAgentProfiles();
    const { id } = await profiles.create(AgentProfileFixtures.adas('Scout'));
    const foreign = AgentProfileFixtures.bench({
      ownerUserId: agentProfilePeople.ada,
      name: 'Kiln',
      workspaceId: otherAgentWorkspaceId,
    });
    const replace = vi.fn();
    const agents = new StoredWorkspaceAgentProfiles({
      revokedRuns: () => new RecordedRevokedRuns(),
      profiles,
      assignments: { replace, listFor: async () => new Map() },
      principals: {
        listInWorkspace: async ({ workspaceId }) =>
          [foreign]
            .filter((bench) => bench.workspaceId === workspaceId)
            .map((bench) => ({
              ...bench,
              createdAt: '2026-03-01T10:00:00Z',
              personal: false,
            })),
      },
      updates: { announce: vi.fn() },
      githubApps: {
        connect: vi.fn(),
        disconnect: vi.fn(),
        listFor: async () => new Map(),
      },
    });

    await expect(
      agents.assignBenches({
        workspaceId: foundingWorkspaceId,
        id,
        assignment: {
          benches: [{ benchId: foreign.id }],
          defaultBenchId: foreign.id,
        },
      }),
    ).rejects.toThrow(BenchNotFoundError);
    expect(replace).not.toHaveBeenCalled();
  });
});
