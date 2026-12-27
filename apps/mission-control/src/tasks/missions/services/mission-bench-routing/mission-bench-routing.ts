import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { PersonalBench } from '#src/benches/definitions/personal-bench/personal-bench.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';

const pickedMissionBenchRoutingPropsSchema = z.object({
  benches: z.custom<TaskBenchPicker>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
});

/** The bench a proposed mission would be queued to. */
export interface RoutedMissionBench {
  benchId: string;
  /** Null when the bench is not one of the person's in the workspace. */
  bench: TaskBenchView | null;
}

export interface MissionBenchRouting {
  /**
   * The bench task routing would queue to: the chosen one, else the agent's default, else the
   * person's default when it is one of the workspace's and not someone else's Personal bench.
   * Null when none of those names a bench.
   */
  route(mission: ProposedMission): Promise<RoutedMissionBench | null>;
  /** Whether the bench is Personal to someone other than the person starting the mission. */
  turnsAway(
    mission: ProposedMission,
    account: ServicePrincipal | null,
  ): boolean;
}

export class PickedMissionBenchRouting implements MissionBenchRouting {
  private readonly benches: TaskBenchPicker;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly settings: Pick<TaskSettingsRepository, 'get'>;

  constructor(props: z.input<typeof pickedMissionBenchRoutingPropsSchema>) {
    const parsed = pickedMissionBenchRoutingPropsSchema.parse(props);
    this.benches = parsed.benches;
    this.principals = parsed.principals;
    this.settings = parsed.settings;
  }

  async route(mission: ProposedMission): Promise<RoutedMissionBench | null> {
    const benches = await this.benches.list({
      userId: mission.ownerUserId,
      workspaceId: mission.workspaceId,
    });
    const found = (benchId: string | undefined) =>
      benches.find((bench) => bench.benchId === benchId) ?? null;

    const named =
      mission.benchId ??
      mission.agent.benches.find((bench) => bench.isDefault)?.benchId;
    if (named !== undefined) {
      return { benchId: named, bench: found(named) };
    }

    const settings = await this.settings.get(mission);
    const chosen = found(settings?.defaultBenchId ?? undefined);
    if (chosen === null) {
      return null;
    }
    const account = await this.principals.find({ id: chosen.benchId });
    return this.turnsAway(mission, account)
      ? null
      : { benchId: chosen.benchId, bench: chosen };
  }

  turnsAway(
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
