import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  StatusStageList,
  StatusStageTarget,
  WorkItemStage,
} from '#lib/api/status-stages/status-stage-contracts.ts';
import type { StatusStageChanges } from '#lib/api/status-stages/status-stages.ts';

/**
 * What reading or changing the stage mapping gave. `lists` carries every list to show now,
 * `problem` a message to show, and `signed-out` means the session is gone.
 */
export type StatusStageOutcome =
  | { kind: 'lists'; lists: StatusStageList[] }
  | { kind: 'problem'; message: string }
  | { kind: 'signed-out' };

export const statusStageFlowPropsSchema = z.object({
  stages: z.custom<StatusStageChanges>(),
});

export type StatusStageFlowProps = z.input<typeof statusStageFlowPropsSchema>;

/** The stages a person gives their Jira sites’ and GitHub Projects’ statuses, as Settings changes them. */
export class StatusStageFlow {
  private readonly stages: StatusStageChanges;

  constructor(props: StatusStageFlowProps) {
    this.stages = statusStageFlowPropsSchema.parse(props).stages;
  }

  async load(): Promise<StatusStageOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list your statuses. Reload to try again.',
      run: async () => this.stages.list(),
    });
  }

  async change(
    props: StatusStageTarget & { stage: WorkItemStage },
  ): Promise<StatusStageOutcome> {
    return this.attempt({
      failure: `Dash couldn’t save the stage for ${props.statusName}. Try again.`,
      run: async () => this.stages.change(props),
    });
  }

  async reset(props: StatusStageTarget): Promise<StatusStageOutcome> {
    return this.attempt({
      failure: `Dash couldn’t reset ${props.statusName}. Try again.`,
      run: async () => this.stages.reset(props),
    });
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<{ lists: StatusStageList[] }>;
  }): Promise<StatusStageOutcome> {
    try {
      const { lists } = await props.run();
      return { kind: 'lists', lists };
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      return { kind: 'problem', message: props.failure };
    }
  }
}
