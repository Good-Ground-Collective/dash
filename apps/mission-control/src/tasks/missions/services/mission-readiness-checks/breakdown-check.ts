import { z } from 'zod';

import type { ObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type { MissionReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { GithubIssueReference } from '#src/tasks/missions/definitions/github-issue-reference/github-issue-reference.ts';

const ticketBreakdownCheckPropsSchema = z.object({
  cycles: z.custom<Pick<ObjectiveDependencyCycles, 'findIn'>>(),
});

/** The objective is broken down into tickets that can be worked in some order. */
export class TicketBreakdownCheck implements MissionReadinessCheck {
  readonly id = 'breakdown';
  private readonly cycles: Pick<ObjectiveDependencyCycles, 'findIn'>;

  constructor(props: z.input<typeof ticketBreakdownCheckPropsSchema>) {
    this.cycles = ticketBreakdownCheckPropsSchema.parse(props).cycles;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessResult> {
    const { objective } = mission;
    if (objective.tickets.length === 0) {
      return { status: 'fail', detail: 'There are no tickets to work.' };
    }

    const cycles = await this.cycles.findIn(objective);
    if (cycles.length > 0) {
      const named = cycles
        .map((cycle) => TicketBreakdownCheck.names(objective, cycle))
        .join('; ');
      const counted = cycles.length === 1 ? 'a cycle' : 'cycles';
      return {
        status: 'fail',
        detail: `Tickets block each other in ${counted}: ${named}.`,
      };
    }
    if (objective.provider === 'jira') {
      return {
        status: 'warn',
        detail:
          'Jira dependencies aren’t synced, so cycles can’t be ruled out.',
      };
    }
    return { status: 'pass', detail: null };
  }

  /** Each ticket as `owner/name#number`, or by its title where its URL names no GitHub issue. */
  private static names(
    objective: MissionObjective,
    cycle: readonly string[],
  ): string {
    return cycle
      .map((nodeId) => {
        const ticket = objective.connectionTickets.find(
          (candidate) => candidate.nodeId === nodeId,
        );
        const issue = GithubIssueReference.of(ticket?.url ?? '');
        return issue === null
          ? (ticket?.title ?? nodeId)
          : `${issue.repository}#${issue.number}`;
      })
      .join(', ');
  }
}
