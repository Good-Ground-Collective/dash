import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { macOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import type { ChatIgnoredReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { MissionSandbox } from '#src/tasks/missions/definitions/mission-sandbox/mission-sandbox.ts';
import { TrackerNodeName } from '#src/tasks/missions/definitions/tracker-node-name/tracker-node-name.ts';
import {
  type MissionBenchRouting,
  PickedMissionBenchRouting,
} from '#src/tasks/missions/services/mission-bench-routing/mission-bench-routing.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';

const macHostCheckPropsSchema = z.object({
  benches: z.custom<TaskBenchPicker>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
  capabilities: z.custom<BenchCapabilities>(),
});

/** A mission marked for the host has a Mac to run on. A warning names what is marked. */
export class MacHostCheck implements ChatIgnoredReadinessCheck {
  readonly id = 'host';
  readonly blocksChatWhenUnanswered = false;
  private readonly routing: MissionBenchRouting;
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof macHostCheckPropsSchema>) {
    const parsed = macHostCheckPropsSchema.parse(props);
    this.routing = new PickedMissionBenchRouting(parsed);
    this.capabilities = parsed.capabilities;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessResult> {
    const { sandbox, markedNodes } = MissionSandbox.resolve(mission.objective);
    if (sandbox === 'container') {
      return { status: 'pass', detail: null };
    }

    const names = markedNodes
      .map((node) => TrackerNodeName.of(node))
      .join(', ');
    const marked = `Marked for a Mac host: ${names}.`;
    const routed = await this.routing.route(mission);
    if (routed === null) {
      return { status: 'fail', detail: `${marked} No bench is chosen.` };
    }
    if (routed.bench === null) {
      return {
        status: 'fail',
        detail: `${marked} That bench is not in this workspace.`,
      };
    }

    const { os } = await this.capabilities.of(routed);
    return os === macOperatingSystem
      ? { status: 'warn', detail: marked }
      : {
          status: 'fail',
          detail: `${marked} “${routed.bench.name}” is not a Mac.`,
        };
  }
}
