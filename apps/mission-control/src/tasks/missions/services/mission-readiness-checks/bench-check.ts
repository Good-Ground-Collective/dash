import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { PersonalBench } from '#src/benches/definitions/personal-bench/personal-bench.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import type { MissionReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

const agentBenchCheckPropsSchema = z.object({
  benches: z.custom<TaskBenchPicker>(),
  slots: z.custom<BenchSlots>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
});

const flightRulesPlugin = 'flight-rules@flight-rules';

/** The bench the mission would run on can take it now and has room for it. */
export class AgentBenchCheck implements MissionReadinessCheck {
  readonly id = 'bench';
  private readonly benches: TaskBenchPicker;
  private readonly slots: BenchSlots;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly settings: Pick<TaskSettingsRepository, 'get'>;

  constructor(props: z.input<typeof agentBenchCheckPropsSchema>) {
    const parsed = agentBenchCheckPropsSchema.parse(props);
    this.benches = parsed.benches;
    this.slots = parsed.slots;
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.settings = parsed.settings;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessResult> {
    const benches = await this.benches.list({
      userId: mission.ownerUserId,
      workspaceId: mission.workspaceId,
    });
    const benchId = await this.routedBenchId(mission, benches);
    if (benchId === null) {
      return {
        status: 'fail',
        detail:
          'No bench is chosen and neither the agent nor you have a default bench.',
      };
    }
    const bench = benches.find((candidate) => candidate.benchId === benchId);
    if (bench === undefined) {
      return { status: 'fail', detail: 'That bench is not in this workspace.' };
    }

    const account = await this.principals.find({ id: bench.benchId });
    const problem =
      AgentBenchCheck.unfit(mission, bench, account) ??
      (await this.crowded(mission, bench));
    if (problem !== null) {
      return { status: 'fail', detail: problem };
    }
    return (await this.hasFlightRules(account))
      ? { status: 'pass', detail: null }
      : {
          status: 'warn',
          detail: `“${bench.name}” does not list the ${flightRulesPlugin} plugin.`,
        };
  }

  /**
   * The bench task routing would queue to: the chosen one, else the agent's default, else the
   * person's default when it is one of `benches` and not someone else's Personal bench.
   */
  private async routedBenchId(
    mission: ProposedMission,
    benches: readonly TaskBenchView[],
  ): Promise<string | null> {
    const named =
      mission.benchId ??
      mission.agent.benches.find((bench) => bench.isDefault)?.benchId;
    if (named !== undefined) {
      return named;
    }
    const settings = await this.settings.get(mission);
    const chosen = benches.find(
      (bench) => bench.benchId === settings?.defaultBenchId,
    );
    if (chosen === undefined) {
      return null;
    }
    const account = await this.principals.find({ id: chosen.benchId });
    return AgentBenchCheck.turnsAway(mission, account) ? null : chosen.benchId;
  }

  private async crowded(
    mission: ProposedMission,
    bench: TaskBenchView,
  ): Promise<string | null> {
    const needed = 1 + mission.ticketsInFlight;
    const { free } = await this.slots.of(bench.benchId);
    const slots = free === 1 ? 'slot' : 'slots';
    return free >= needed
      ? null
      : `“${bench.name}” has ${free} free ${slots} and the mission needs ${needed}.`;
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
      state?.info?.plugins?.some(({ id }) => id === flightRulesPlugin) ?? false
    );
  }

  /** Why the bench can't run the agent's mission at all, or null when it can. */
  private static unfit(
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
    if (AgentBenchCheck.turnsAway(mission, account)) {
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

  /** Whether the bench is Personal to someone other than the person starting the mission. */
  private static turnsAway(
    mission: ProposedMission,
    account: ServicePrincipal | null,
  ): boolean {
    return (
      account !== null &&
      PersonalBench.refuses({
        bench: account,
        workOwnerId: mission.ownerUserId,
      })
    );
  }
}
