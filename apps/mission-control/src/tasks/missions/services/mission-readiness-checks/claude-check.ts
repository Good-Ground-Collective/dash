import { z } from 'zod';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type {
  ChatBlockingReadinessCheck,
  MissionReadinessFinding,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';

const lentClaudeCheckPropsSchema = z.object({
  tokens: z.custom<Pick<ClaudeTokenSelection, 'standingFor'>>(),
});

/** A token's standing always says why. */
type ClaudeStanding = MissionReadinessResult & { detail: string };

/** Under this share of the five-hour window, a mission is likely to stall before it resets. */
const lowHeadroom = 0.2;

/** Shares are compared in millionths: `1 - 0.8` falls a hair short of 0.2 in floating point. */
const millionths = 1_000_000;

/** The person starting the mission has lent the agent a Claude token with room left to work on. A preparation chat draws on the agent's usual token, not one picked for the mission. A failed lookup of the picked token still makes the chat unavailable, because the check then has no answer. */
export class LentClaudeCheck implements ChatBlockingReadinessCheck {
  readonly id = 'claude';
  readonly blocksChatWhenUnanswered = true;
  private readonly tokens: Pick<ClaudeTokenSelection, 'standingFor'>;

  constructor(props: z.input<typeof lentClaudeCheckPropsSchema>) {
    this.tokens = lentClaudeCheckPropsSchema.parse(props).tokens;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessFinding> {
    const picked = this.standing(mission, mission.claudeTokenId);
    const usual =
      mission.claudeTokenId === undefined
        ? picked
        : this.standing(mission, undefined);

    const [row, chatBlocker] = await Promise.all([
      picked,
      LentClaudeCheck.chatBlocker(usual),
    ]);

    return { ...row, chatBlocker };
  }

  /** How `claudeTokenId` stands, or without one the agent's usual token. */
  private async standing(
    mission: ProposedMission,
    claudeTokenId: string | undefined,
  ): Promise<ClaudeStanding> {
    const token = await this.tokens.standingFor({
      workspaceId: mission.workspaceId,
      agentProfileId: mission.agent.id,
      starterUserId: mission.ownerUserId,
      claudeTokenId,
      now: new Date(),
    });
    if (token === null) {
      return {
        status: 'fail',
        detail:
          claudeTokenId === undefined
            ? 'No Claude token lent to the agent can be used.'
            : 'That Claude token is not lent to the agent or can’t be used.',
      };
    }
    return LentClaudeCheck.judged(token);
  }

  /** Why the agent's usual token stops a chat, or undefined when it doesn't. A failed lookup stops one too. */
  private static async chatBlocker(
    usual: Promise<ClaudeStanding>,
  ): Promise<string | undefined> {
    try {
      const { status, detail } = await usual;
      return status === 'fail' ? detail : undefined;
    } catch {
      return 'The agent’s usual Claude token could not be checked.';
    }
  }

  private static judged(token: ClaudeTokenStanding): ClaudeStanding {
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
