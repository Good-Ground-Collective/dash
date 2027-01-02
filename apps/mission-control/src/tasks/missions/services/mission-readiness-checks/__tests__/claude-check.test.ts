import { describe, expect, it, vi } from 'vitest';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { LentClaudeCheck } from '#src/tasks/missions/services/mission-readiness-checks/claude-check.ts';

const resetsAt = new Date('2026-12-24T15:00:00Z');

/** The check over token standings a test gives it. */
class ClaudeRun {
  static standing(changes: Partial<ClaudeTokenStanding> = {}) {
    return {
      label: 'Work',
      rejected: false,
      headroom: 0.75,
      resetsAt,
      ...changes,
    };
  }

  static finding(token: ClaudeTokenStanding | null) {
    return new LentClaudeCheck({
      tokens: { standingFor: async () => token },
    }).run(ProposedMissionFixtures.mission());
  }

  /** The mission's row alone. */
  static async row(token: ClaudeTokenStanding | null) {
    const { chatBlocker: _chat, ...row } = await ClaudeRun.finding(token);
    return row;
  }

  /** An agent whose usual token is `usual`, with `picked` chosen for the mission. */
  static picking(
    picked: ClaudeTokenStanding | null,
    usual: ClaudeTokenStanding | null,
  ) {
    return new LentClaudeCheck({
      tokens: {
        standingFor: async ({ claudeTokenId }) =>
          claudeTokenId === undefined ? usual : picked,
      },
    }).run(ProposedMissionFixtures.mission({ claudeTokenId: 'picked' }));
  }
}

describe('LentClaudeCheck', () => {
  it('passes a token with room and names it and its reset', async () => {
    await expect(ClaudeRun.row(ClaudeRun.standing())).resolves.toEqual({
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
        ClaudeRun.row(ClaudeRun.standing({ headroom: 1 - utilization })),
      ).resolves.toEqual({
        status,
        detail: `“Work” has ${percent}% of its five-hour window left; resets 2026-12-24T15:00:00.000Z.`,
      });
    },
  );

  it('fails a rejected token and names its reset', async () => {
    await expect(
      ClaudeRun.row(ClaudeRun.standing({ rejected: true, headroom: 0 })),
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
    await expect(ClaudeRun.row(null)).resolves.toEqual({
      status: 'fail',
      detail: 'No Claude token lent to the agent can be used.',
    });
  });
});

describe('LentClaudeCheck and a preparation chat', () => {
  it.each([
    ['rate limited', ClaudeRun.standing({ rejected: true })],
    ['unusable', null],
  ])(
    'leaves a chat available when the picked token is %s',
    async (_name, picked) => {
      await expect(
        ClaudeRun.picking(picked, ClaudeRun.standing()),
      ).resolves.toMatchObject({
        status: 'fail',
        chatBlocker: undefined,
      });
    },
  );

  it.each([
    [
      'rate limited',
      ClaudeRun.standing({ label: 'Usual', rejected: true }),
      '“Usual” is rate limited; resets 2026-12-24T15:00:00.000Z.',
    ],
    ['missing', null, 'No Claude token lent to the agent can be used.'],
  ])(
    'stops a chat alone when the usual token is %s',
    async (_name, usual, blocker) => {
      await expect(
        ClaudeRun.picking(ClaudeRun.standing(), usual),
      ).resolves.toEqual({
        status: 'pass',
        detail: expect.stringContaining('“Work” has 75%'),
        chatBlocker: blocker,
      });
    },
  );

  it('does not let a low token stop a chat', async () => {
    await expect(
      ClaudeRun.finding(ClaudeRun.standing({ headroom: 0.1 })),
    ).resolves.toMatchObject({
      status: 'warn',
      chatBlocker: undefined,
    });
  });

  it('asks once when no token was picked', async () => {
    const standingFor = vi.fn(async () => ClaudeRun.standing());

    await new LentClaudeCheck({ tokens: { standingFor } }).run(
      ProposedMissionFixtures.mission(),
    );

    expect(standingFor).toHaveBeenCalledTimes(1);
  });
});

describe('LentClaudeCheck when the usual token can’t be looked up', () => {
  it('keeps the picked token’s row when the usual lookup fails', async () => {
    const standingFor = async (props: {
      claudeTokenId?: string | undefined;
    }) => {
      if (props.claudeTokenId === undefined) {
        throw new TypeError('boom');
      }
      return ClaudeRun.standing();
    };

    await expect(
      new LentClaudeCheck({ tokens: { standingFor } }).run(
        ProposedMissionFixtures.mission({ claudeTokenId: 'picked' }),
      ),
    ).resolves.toEqual({
      status: 'pass',
      detail:
        '“Work” has 75% of its five-hour window left; resets 2026-12-24T15:00:00.000Z.',
      chatBlocker: 'The agent’s usual Claude token could not be checked.',
    });
  });
});
