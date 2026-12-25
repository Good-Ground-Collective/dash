import { describe, expect, it, vi } from 'vitest';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { LentClaudeCheck } from '#src/tasks/missions/services/mission-readiness-checks/claude-check.ts';

const resetsAt = new Date('2026-12-24T15:00:00Z');

describe('LentClaudeCheck', () => {
  const standing = (changes: Partial<ClaudeTokenStanding> = {}) => ({
    label: 'Work',
    rejected: false,
    headroom: 0.75,
    resetsAt,
    ...changes,
  });

  const run = (token: ClaudeTokenStanding | null) =>
    new LentClaudeCheck({ tokens: { standingFor: async () => token } }).run(
      ProposedMissionFixtures.mission(),
    );

  it('passes a token with room and names it and its reset', async () => {
    await expect(run(standing())).resolves.toEqual({
      status: 'pass',
      detail:
        '“Work” has 75% of its five-hour window left; resets 2026-12-24T15:00:00.000Z.',
    });
  });

  it.each([
    [0.8, 'pass', 20],
    [0.801, 'warn', 19],
    [0.804, 'warn', 19],
    [0.81, 'warn', 19],
  ])(
    'answers utilization %d with %s and %d%% left',
    async (utilization, status, percent) => {
      await expect(
        run(standing({ headroom: 1 - utilization })),
      ).resolves.toEqual({
        status,
        detail: `“Work” has ${percent}% of its five-hour window left; resets 2026-12-24T15:00:00.000Z.`,
      });
    },
  );

  it('fails a rejected token and names its reset', async () => {
    await expect(
      run(standing({ rejected: true, headroom: 0 })),
    ).resolves.toEqual({
      status: 'fail',
      detail: '“Work” is rate limited; resets 2026-12-24T15:00:00.000Z.',
    });
  });

  it('asks only about the tokens of the person starting the mission', async () => {
    const mission = ProposedMissionFixtures.mission();
    const standingFor = vi.fn(async () => null);

    await new LentClaudeCheck({ tokens: { standingFor } }).run(mission);

    expect(standingFor).toHaveBeenCalledWith(
      expect.objectContaining({ starterUserId: mission.ownerUserId }),
    );
  });

  it('fails when no token can be used', async () => {
    await expect(run(null)).resolves.toEqual({
      status: 'fail',
      detail: 'No Claude token lent to the agent can be used.',
    });
  });
});
