import { z } from 'zod';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { MissionReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';

const lentClaudeCheckPropsSchema = z.object({
  tokens: z.custom<Pick<ClaudeTokenSelection, 'standingFor'>>(),
});

/** Under this share of the five-hour window, a mission is likely to stall before it resets. */
const lowHeadroom = 0.2;

/** Shares are compared in millionths: `1 - 0.8` falls a hair short of 0.2 in floating point. */
const millionths = 1_000_000;

/** The person starting the mission has lent the agent a Claude token with room left to work on. */
export class LentClaudeCheck implements MissionReadinessCheck {
  readonly id = 'claude';
  private readonly tokens: Pick<ClaudeTokenSelection, 'standingFor'>;

  constructor(props: z.input<typeof lentClaudeCheckPropsSchema>) {
    this.tokens = lentClaudeCheckPropsSchema.parse(props).tokens;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessResult> {
    const token = await this.tokens.standingFor({
      workspaceId: mission.workspaceId,
      agentProfileId: mission.agent.id,
      starterUserId: mission.ownerUserId,
      claudeTokenId: mission.claudeTokenId,
      now: new Date(),
    });
    if (token === null) {
      return {
        status: 'fail',
        detail:
          mission.claudeTokenId === undefined
            ? 'No Claude token lent to the agent can be used.'
            : 'That Claude token is not lent to the agent or can’t be used.',
      };
    }
    return LentClaudeCheck.judged(token);
  }

  private static judged(token: ClaudeTokenStanding): MissionReadinessResult {
    const reset =
      token.resetsAt === null
        ? 'no reset is due'
        : `resets ${token.resetsAt.toISOString()}`;
    if (token.rejected) {
      return {
        status: 'fail',
        detail: `“${token.label}” is rate limited; ${reset}.`,
      };
    }
    const headroom = Math.round(token.headroom * millionths);
    const percent = Math.floor((headroom * 100) / millionths);
    return {
      status: headroom < lowHeadroom * millionths ? 'warn' : 'pass',
      detail: `“${token.label}” has ${percent}% of its five-hour window left; ${reset}.`,
    };
  }
}
