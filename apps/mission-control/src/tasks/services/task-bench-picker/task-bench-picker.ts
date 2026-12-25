import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { benchInfoPayloadSchema } from '#src/benches/contracts/bench-report.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { BenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { EffectiveBenchConfig } from '#src/benches/services/effective-bench-config/effective-bench-config.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

const ownerTaskBenchPickerPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  configs: z.custom<Pick<BenchConfigRepository, 'findAll'>>(),
  slots: z.custom<BenchSlots>(),
});

const onlineFloorMilliseconds = 5 * 60 * 1000;
const intervalMultiple = 2.5;
const unreadyReason = "This bench's daemon does not run tasks yet";

export interface TaskBenchPicker {
  /** The benches the person paired in the workspace and whether each can take a task now. A colleague's bench is left out, because tasks are still written only to their owner's own benches. */
  list(props: TaskRequester): Promise<TaskBenchView[]>;
}

/**
 * What the person sees when choosing a bench: presence by the same rule the benches page uses
 * (`apps/web/src/lib/benches/freshness/bench-freshness.ts` is its twin, so a change to one is a
 * change to the other), whether the bench was paired for tasks, what its daemon last said about
 * running them, and how full its slots are.
 */
export class OwnerTaskBenchPicker implements TaskBenchPicker {
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly configs: Pick<BenchConfigRepository, 'findAll'>;
  private readonly slots: BenchSlots;

  constructor(props: z.input<typeof ownerTaskBenchPickerPropsSchema>) {
    const parsed = ownerTaskBenchPickerPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.configs = parsed.configs;
    this.slots = parsed.slots;
  }

  async list(props: TaskRequester): Promise<TaskBenchView[]> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    const benches = principals.filter(
      (principal) =>
        principal.benchId !== null &&
        principal.ownerUserId === props.ownerUserId,
    );
    const configs = await this.configs.findAll({
      principalIds: benches.map((bench) => bench.id),
    });
    const now = new Date();

    return Promise.all(
      benches.map(async (bench) => {
        const state = await this.states.find({
          workspaceId: bench.workspaceId,
          benchId: bench.benchId ?? '',
        });
        const overrides = configs.find(
          (config) => config.principalId === bench.id,
        )?.overrides;
        const { capacity, used } = await this.slots.of(bench.id);
        return this.view({
          bench,
          slots: { capacity, used },
          state,
          samplingIntervalSeconds:
            overrides === undefined
              ? null
              : EffectiveBenchConfig.samplingIntervalSeconds(overrides),
          now,
        });
      }),
    );
  }

  private view(props: {
    bench: ServicePrincipal;
    slots: TaskBenchView['slots'];
    state: BenchState | null;
    samplingIntervalSeconds: number | null;
    now: Date;
  }): TaskBenchView {
    const info = benchInfoPayloadSchema
      .pick({ tasks: true })
      .safeParse(props.state?.info ?? {});
    const reported = info.success ? info.data.tasks : undefined;
    return {
      benchId: props.bench.id,
      name: props.bench.name,
      online: OwnerTaskBenchPicker.online(props),
      allowed: props.bench.scopes.includes('bench:tasks'),
      ready: reported?.ready ?? false,
      reason:
        reported === undefined ? unreadyReason : (reported.reason ?? null),
      chat: reported?.chat === true,
      slots: props.slots,
    };
  }

  private static online(props: {
    state: BenchState | null;
    samplingIntervalSeconds: number | null;
    now: Date;
  }): boolean {
    const reportedAt = props.state?.lastReportedAt ?? null;
    if (reportedAt === null) {
      return false;
    }
    const window = Math.max(
      onlineFloorMilliseconds,
      intervalMultiple * (props.samplingIntervalSeconds ?? 0) * 1000,
    );
    return props.now.getTime() - Date.parse(reportedAt) <= window;
  }
}
