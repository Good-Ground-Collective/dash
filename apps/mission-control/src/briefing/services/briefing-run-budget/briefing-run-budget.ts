import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { BriefingSnapshotDigest } from '#src/briefing/contracts/briefing-snapshot.ts';
import type { BriefingBudget } from '#src/briefing/services/briefing-budget/briefing-budget.ts';
import { BriefingWriteAttempt } from '#src/briefing/services/briefing-write-attempt/briefing-write-attempt.ts';
import type { BriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';
import type {
  BriefingModel,
  BriefingModels,
} from '#src/platform/definitions/config/briefing-environment.ts';

const pricedBriefingRunBudgetPropsSchema = z.object({
  budget: z.custom<Pick<BriefingBudget, 'standing'>>(),
  models: z.custom<BriefingModels>(),
});

/** What one run may spend, and the model it would spend it on. */
export interface RunBudget {
  spentMicroUsd: number;
  capMicroUsd: number;
  model: BriefingModel;
}

/** What the step checkpoints. A checkpoint made before models could be chosen has no model. */
type CheckpointedRunBudget = Omit<RunBudget, 'model'> &
  Partial<Pick<RunBudget, 'model'>>;

export interface BriefingRunBudget {
  of(props: { workspaceId: string; now: Date }): Promise<RunBudget>;
  /** `of` as one durable step, so a replayed run keeps the model and prices it started with. */
  asStep(props: { workspaceId: string; now: Date }): Promise<RunBudget>;
}

/** The workspace's standing this month, with the prices of the model it chose. */
export class PricedBriefingRunBudget implements BriefingRunBudget {
  private readonly budget: Pick<BriefingBudget, 'standing'>;
  private readonly models: BriefingModels;

  constructor(props: z.input<typeof pricedBriefingRunBudgetPropsSchema>) {
    const parsed = pricedBriefingRunBudgetPropsSchema.parse(props);
    this.budget = parsed.budget;
    this.models = parsed.models;
  }

  async of(props: { workspaceId: string; now: Date }): Promise<RunBudget> {
    const { spentMicroUsd, capMicroUsd, briefingModel } =
      await this.budget.standing(props);
    const model =
      this.models.find((offered) => offered.model === briefingModel) ??
      this.models[0];
    return { spentMicroUsd, capMicroUsd, model };
  }

  async asStep(props: { workspaceId: string; now: Date }): Promise<RunBudget> {
    const checkpointed = await DBOS.runStep(
      (): Promise<CheckpointedRunBudget> => this.of(props),
      { name: 'briefingBudget' },
    );
    return { ...checkpointed, model: checkpointed.model ?? this.models[0] };
  }

  /** Whether the worst case of every attempt still fits under the cap. */
  static affords(
    props: RunBudget & {
      writer: BriefingWriter;
      snapshot: BriefingSnapshotDigest;
      attempts: number;
    },
  ): boolean {
    const worstCase = BriefingWriteAttempt.worstCaseCostMicroUsd(props);
    return props.spentMicroUsd + worstCase <= props.capMicroUsd;
  }
}
