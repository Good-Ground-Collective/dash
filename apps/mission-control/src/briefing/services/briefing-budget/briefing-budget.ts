import { z } from 'zod';

import type { BriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import {
  BudgetMonth,
  type BudgetMonthWindow,
} from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const workspaceBriefingBudgetPropsSchema = z.object({
  briefings: z.custom<Pick<BriefingRepository, 'spentSince'>>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
});

/** What a workspace has spent on briefings in its budget month, against what it may spend. */
export interface BriefingStanding {
  month: BudgetMonthWindow;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** The model the workspace's runs are written with. */
  briefingModel: string;
}

export interface BriefingBudget {
  /** The budget month `now` falls in, on the workspace's own clock. */
  month(props: { workspaceId: string; now: Date }): Promise<BudgetMonthWindow>;
  standing(props: {
    workspaceId: string;
    now: Date;
  }): Promise<BriefingStanding>;
}

/** Each workspace has a briefing budget of its own, which only its own runs count toward. */
export class WorkspaceBriefingBudget implements BriefingBudget {
  private readonly briefings: Pick<BriefingRepository, 'spentSince'>;
  private readonly workspaceSettings: Pick<WorkspaceSettings, 'effective'>;
  private readonly workspaceTimeZones: WorkspaceTimeZoneReader;

  constructor(props: z.input<typeof workspaceBriefingBudgetPropsSchema>) {
    const parsed = workspaceBriefingBudgetPropsSchema.parse(props);
    this.briefings = parsed.briefings;
    this.workspaceSettings = parsed.workspaceSettings;
    this.workspaceTimeZones = parsed.workspaceTimeZones;
  }

  async month(props: {
    workspaceId: string;
    now: Date;
  }): Promise<BudgetMonthWindow> {
    return BudgetMonth.of({
      now: props.now,
      timeZone: await this.workspaceTimeZones.zone({
        workspaceId: props.workspaceId,
      }),
    });
  }

  async standing(props: {
    workspaceId: string;
    now: Date;
  }): Promise<BriefingStanding> {
    const { workspaceId } = props;
    const month = await this.month(props);
    const [spentMicroUsd, { effective }] = await Promise.all([
      this.briefings.spentSince({ since: month.startsAt, workspaceId }),
      this.workspaceSettings.effective({ workspaceId }),
    ]);

    return {
      month,
      spentMicroUsd,
      capMicroUsd: effective.briefingMonthlyBudgetMicroUsd,
      briefingModel: effective.briefingModel,
    };
  }
}
