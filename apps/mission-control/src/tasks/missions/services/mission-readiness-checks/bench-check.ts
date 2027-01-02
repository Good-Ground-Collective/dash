import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { flightRulesPluginId } from '#src/benches/definitions/flight-rules-plugin/flight-rules-plugin.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import type {
  MissionReadinessCheck,
  MissionReadinessFinding,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import {
  type MissionBenchRouting,
  PickedMissionBenchRouting,
} from '#src/tasks/missions/services/mission-bench-routing/mission-bench-routing.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

const agentBenchCheckPropsSchema = z.object({
  benches: z.custom<TaskBenchPicker>(),
  slots: z.custom<BenchSlots>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
  capabilities: z.custom<BenchCapabilities>(),
});

/** The bench the mission would run on can take it now and has room for it. A preparation chat needs the same bench, able to run agents, with one free slot. */
export class AgentBenchCheck implements MissionReadinessCheck {
  readonly id = 'bench';
  readonly chatNeedsAnswer = true;
  private readonly routing: MissionBenchRouting;
  private readonly slots: BenchSlots;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof agentBenchCheckPropsSchema>) {
    const parsed = agentBenchCheckPropsSchema.parse(props);
    this.routing = new PickedMissionBenchRouting(parsed);
    this.slots = parsed.slots;
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.capabilities = parsed.capabilities;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessFinding> {
    const routed = await this.routing.route(mission);
    if (routed === null) {
      return AgentBenchCheck.blockingBoth(
        'No bench is chosen and neither the agent nor you have a default bench.',
      );
    }

    const { bench } = routed;
    if (bench === null) {
      return AgentBenchCheck.blockingBoth(
        'That bench is not in this workspace.',
      );
    }

    const account = await this.principals.find({ id: bench.benchId });
    const unfit = this.unfit(mission, bench, account);
    if (unfit !== null) {
      return AgentBenchCheck.blockingBoth(unfit);
    }

    const { free } = await this.slots.of({
      workspaceId: mission.workspaceId,
      benchId: bench.benchId,
    });
    const chatBlocker = await this.chatBlocker(bench, free);

    const crowded = AgentBenchCheck.crowded(mission, bench, free);
    if (crowded !== null) {
      return { status: 'fail', detail: crowded, chatBlocker };
    }

    return (await this.hasFlightRules(account))
      ? { status: 'pass', detail: null, chatBlocker }
      : {
          status: 'warn',
          detail: `“${bench.name}” does not list the ${flightRulesPluginId} plugin.`,
          chatBlocker,
        };
  }

  /** Why a bench fit to run tasks still can't take a chat now, or null when it can. */
  private async chatBlocker(
    bench: TaskBenchView,
    free: number,
  ): Promise<string | null> {
    const { agents } = await this.capabilities.of({ benchId: bench.benchId });

    if (!agents) {
      return `“${bench.name}” can’t run agents.`;
    }
    return free >= 1 ? null : `“${bench.name}” has no free slot for a chat.`;
  }

  private async hasFlightRules(
    principal: ServicePrincipal | null,
  ): Promise<boolean> {
    const state =
      principal?.benchId == null
        ? null
        : await this.states.find({
            workspaceId: principal.workspaceId,
            benchId: principal.benchId,
          });
    return (
      state?.info?.plugins?.some(({ id }) => id === flightRulesPluginId) ??
      false
    );
  }

  /** Why the bench can't run the agent's mission at all, or null when it can. */
  private unfit(
    mission: ProposedMission,
    bench: TaskBenchView,
    account: ServicePrincipal | null,
  ): string | null {
    const assigned = mission.agent.benches;
    const name = `“${bench.name}”`;
    if (
      assigned.length > 0 &&
      !assigned.some(({ benchId }) => benchId === bench.benchId)
    ) {
      return `${name} is not assigned to this agent.`;
    }
    if (!bench.online) {
      return `${name} is offline.`;
    }
    if (this.routing.turnsAway(mission, account)) {
      return `${name} is Personal to the person who paired it.`;
    }
    if (!bench.allowed) {
      return `${name} is not paired to run tasks.`;
    }
    if (!bench.ready) {
      return `${name} is not ready to run tasks. ${bench.reason ?? ''}`.trim();
    }
    return bench.chat ? null : `${name} can’t run chats.`;
  }

  /** A problem that stops both the mission and a chat. */
  private static blockingBoth(problem: string): MissionReadinessFinding {
    return { status: 'fail', detail: problem, chatBlocker: problem };
  }

  private static crowded(
    mission: ProposedMission,
    bench: TaskBenchView,
    free: number,
  ): string | null {
    const needed = 1 + mission.ticketsInFlight;
    const slots = free === 1 ? 'slot' : 'slots';
    return free >= needed
      ? null
      : `“${bench.name}” has ${free} free ${slots} and the mission needs ${needed}.`;
  }
}
