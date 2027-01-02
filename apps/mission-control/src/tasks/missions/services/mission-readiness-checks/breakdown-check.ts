import { z } from 'zod';

import type { HeldEpic } from '#src/objectives/contracts/held-objective.ts';
import type { ObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type {
  ChatBlockingReadinessCheck,
  MissionReadinessFinding,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { TrackerNodeName } from '#src/tasks/missions/definitions/tracker-node-name/tracker-node-name.ts';

const ticketBreakdownCheckPropsSchema = z.object({
  cycles: z.custom<Pick<ObjectiveDependencyCycles, 'findIn'>>(),
});

/** The objective is broken down into tickets that can be worked in some order. An open epic with none is a warning. Its findings never stop a preparation chat, but without its answer nobody knows whether preparing would help, so an unanswered check does stop one. */
export class TicketBreakdownCheck implements ChatBlockingReadinessCheck {
  readonly id = 'breakdown';
  readonly blocksChatWhenUnanswered = true;
  private readonly cycles: Pick<ObjectiveDependencyCycles, 'findIn'>;

  constructor(props: z.input<typeof ticketBreakdownCheckPropsSchema>) {
    this.cycles = ticketBreakdownCheckPropsSchema.parse(props).cycles;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessFinding> {
    const { objective } = mission;
    const onGithub = objective.provider === 'github';
    if (objective.tickets.length === 0) {
      return {
        status: 'fail',
        detail: 'There are no tickets to work.',
        preparationHelps: onGithub,
      };
    }

    const cycles = await this.cycles.findIn({
      workspaceId: mission.workspaceId,
      objective,
    });
    if (cycles.length > 0) {
      const named = cycles
        .map((cycle) => TicketBreakdownCheck.names(objective, cycle))
        .join('; ');
      const counted = cycles.length === 1 ? 'a cycle' : 'cycles';
      return {
        status: 'fail',
        detail: `Tickets block each other in ${counted}: ${named}.`,
        preparationHelps: onGithub,
      };
    }

    const empty = TicketBreakdownCheck.emptyEpics(objective);
    const warnings = [
      ...(empty.length > 0
        ? [`No tickets yet in: ${empty.map(TrackerNodeName.of).join(', ')}.`]
        : []),
      ...(objective.provider === 'jira'
        ? ['Jira dependencies aren’t synced, so cycles can’t be ruled out.']
        : []),
    ];

    return warnings.length > 0
      ? {
          status: 'warn',
          detail: warnings.join(' '),
          preparationHelps: onGithub && empty.length > 0,
        }
      : { status: 'pass', detail: null };
  }

  /** The open epics that have no ticket, open or closed. */
  private static emptyEpics(objective: MissionObjective): HeldEpic[] {
    const ticketed = new Set(
      objective.tickets.map(({ epicNodeId }) => epicNodeId),
    );
    return objective.epics.filter(
      ({ nodeId, state }) => state === 'open' && !ticketed.has(nodeId),
    );
  }

  /** Each ticket as `TrackerNodeName` names it, or by its id where the connection lacks it. */
  private static names(
    objective: MissionObjective,
    cycle: readonly string[],
  ): string {
    return cycle
      .map((nodeId) => {
        const ticket = objective.connectionTickets.find(
          (candidate) => candidate.nodeId === nodeId,
        );
        return ticket === undefined ? nodeId : TrackerNodeName.of(ticket);
      })
      .join(', ');
  }
}
