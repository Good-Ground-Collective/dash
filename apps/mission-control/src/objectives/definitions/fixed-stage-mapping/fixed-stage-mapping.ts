import type { StageMapping, WorkItemStage } from '@dash/integrations-core';
import { z } from 'zod';

import { workItemStageSchema } from '@dash/integrations-core';

const fixedStageMappingPropsSchema = z.object({
  stage: workItemStageSchema.describe(
    'The stage the shared default rules already gave the status.',
  ),
});

/** Stands for the shared default rules once they have decided: every status it is asked about is in the stage they gave it. */
export class FixedStageMapping implements StageMapping {
  private readonly stage: WorkItemStage;

  constructor(props: z.input<typeof fixedStageMappingPropsSchema>) {
    this.stage = fixedStageMappingPropsSchema.parse(props).stage;
  }

  stageOf(): WorkItemStage {
    return this.stage;
  }
}
