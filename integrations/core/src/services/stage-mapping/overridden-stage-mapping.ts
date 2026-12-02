import { z } from 'zod';

import type { WorkItemStage } from '#src/contracts/work-item.ts';
import type {
  StageMapping,
  TrackerStatus,
} from '#src/services/stage-mapping/stage-mapping.ts';

const overriddenStageMappingPropsSchema = z.object({
  overrides: z
    .custom<ReadonlyMap<string, WorkItemStage>>((value) => value instanceof Map)
    .describe('The stage a person chose for each status name.'),
  fallback: z
    .custom<StageMapping>()
    .describe('Decides the stage of every status the person left alone.'),
});

/** Puts the stages a person chose for status names over another mapping, which decides every other status. */
export class OverriddenStageMapping implements StageMapping {
  private readonly overrides: ReadonlyMap<string, WorkItemStage>;
  private readonly fallback: StageMapping;

  constructor(props: z.input<typeof overriddenStageMappingPropsSchema>) {
    const parsed = overriddenStageMappingPropsSchema.parse(props);
    this.overrides = parsed.overrides;
    this.fallback = parsed.fallback;
  }

  stageOf(status: TrackerStatus): WorkItemStage {
    return this.overrides.get(status.name) ?? this.fallback.stageOf(status);
  }
}
