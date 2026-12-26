import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { BriefingOwner } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { PersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { BriefingSchedule } from '#src/briefing/services/briefing-schedule/briefing-schedule.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const scheduledBriefingDueRunsPropsSchema = z.object({
  people: z.custom<PersonTimeZoneReader>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'listForPerson'>>(),
});

export interface BriefingDueRuns {
  /**
   * A run for each workspace of each person whose own clock reads a briefing hour at `firedAt`:
   * people oldest first, and each person's workspaces oldest first. Reads in workflow steps, so
   * it has to be called from a workflow.
   */
  at(firedAt: Date): Promise<BriefingOwner[]>;
}

export class ScheduledBriefingDueRuns implements BriefingDueRuns {
  private readonly people: PersonTimeZoneReader;
  private readonly workspaces: Pick<WorkspaceRepository, 'listForPerson'>;

  constructor(props: z.input<typeof scheduledBriefingDueRunsPropsSchema>) {
    const parsed = scheduledBriefingDueRunsPropsSchema.parse(props);
    this.people = parsed.people;
    this.workspaces = parsed.workspaces;
  }

  async at(firedAt: Date): Promise<BriefingOwner[]> {
    const people = await DBOS.runStep(() => this.people.people(), {
      name: 'briefingPeople',
    });

    const due: BriefingOwner[] = [];
    for (const { userId, timeZone } of people) {
      if (BriefingSchedule.isBriefingHour({ firedAt, timeZone })) {
        const workspaceIds = await this.workspaceIdsOf({ userId });
        due.push(
          ...workspaceIds.map((workspaceId) => ({ userId, workspaceId })),
        );
      }
    }
    return due;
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
