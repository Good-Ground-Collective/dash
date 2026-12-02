import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

/** The schedule that read each Jira connection's due issues for Needs you. DBOS keeps firing a stored schedule whose workflow is gone, so activation deletes it. */
export const retiredJiraDueScheduleName = 'jira-due-sync-every-15-minutes';

/** The part of DBOS that stores schedules. */
export interface ScheduleStore {
  getSchedule(name: string): Promise<{ scheduleName: string } | null>;
  deleteSchedule(name: string): Promise<void>;
}

const jiraDueRetirementPropsSchema = z.object({
  schedules: z.custom<ScheduleStore>().default(DBOS),
});

/** Ends the due-Jira read that Needs you no longer shows, by deleting the schedule earlier deploys stored. */
export class JiraDueRetirement implements WorkflowModule {
  private readonly schedules: ScheduleStore;

  constructor(props: z.input<typeof jiraDueRetirementPropsSchema> = {}) {
    this.schedules = jiraDueRetirementPropsSchema.parse(props).schedules;
  }

  registerWorkflows(): void {}

  async activate(): Promise<void> {
    if (
      (await this.schedules.getSchedule(retiredJiraDueScheduleName)) !== null
    ) {
      await this.schedules.deleteSchedule(retiredJiraDueScheduleName);
    }
  }
}
