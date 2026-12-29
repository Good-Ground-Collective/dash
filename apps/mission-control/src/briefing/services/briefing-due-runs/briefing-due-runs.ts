import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { BriefingOwner } from '#src/briefing/contracts/briefing-owner.ts';
import type { PersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { BriefingSchedule } from '#src/briefing/services/briefing-schedule/briefing-schedule.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const scheduledBriefingDueRunsPropsSchema = z.object({
  people: z.custom<PersonTimeZoneReader>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'listForPerson'>>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
});

export interface BriefingDueRuns {
  /**
   * A run for each person in each workspace whose briefing hours include what the person's own
   * clock reads at `firedAt`: people oldest first, and each person's workspaces oldest first.
   * Reads in workflow steps, so it has to be called from a workflow.
   */
  at(firedAt: Date): Promise<BriefingOwner[]>;
}

export class ScheduledBriefingDueRuns implements BriefingDueRuns {
  private readonly people: PersonTimeZoneReader;
  private readonly workspaces: Pick<WorkspaceRepository, 'listForPerson'>;
  private readonly workspaceSettings: Pick<WorkspaceSettings, 'effective'>;

  constructor(props: z.input<typeof scheduledBriefingDueRunsPropsSchema>) {
    const parsed = scheduledBriefingDueRunsPropsSchema.parse(props);
    this.people = parsed.people;
    this.workspaces = parsed.workspaces;
    this.workspaceSettings = parsed.workspaceSettings;
  }

  async at(firedAt: Date): Promise<BriefingOwner[]> {
    const people = await DBOS.runStep(() => this.people.people(), {
      name: 'briefingPeople',
    });

    const hoursByWorkspace = new Map<string, readonly number[]>();
    const due: BriefingOwner[] = [];
    for (const { userId, timeZone } of people) {
      for (const workspaceId of await this.workspaceIdsOf({ userId })) {
        const hours =
          hoursByWorkspace.get(workspaceId) ??
          (await this.hoursOf({ workspaceId }));
        hoursByWorkspace.set(workspaceId, hours);

        if (BriefingSchedule.isBriefingHour({ firedAt, timeZone, hours })) {
          due.push({ userId, workspaceId });
        }
      }
    }
    return due;
  }

  private async hoursOf(props: { workspaceId: string }): Promise<number[]> {
    return DBOS.runStep(
      async () => {
        const { effective } = await this.workspaceSettings.effective(props);
        return effective.briefingHours;
      },
      { name: 'briefingWorkspaceHours' },
    );
  }

  private async workspaceIdsOf(props: { userId: string }): Promise<string[]> {
    return DBOS.runStep(
      async () => {
        const workspaces = await this.workspaces.listForPerson(props);
        return workspaces.map(({ id }) => id);
      },
      { name: 'briefingWorkspaces' },
    );
  }
}
