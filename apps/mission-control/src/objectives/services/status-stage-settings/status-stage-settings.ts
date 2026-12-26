import type { WorkItemStage } from '@dash/integrations-core';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type {
  StatusStageLists,
  StatusStageTarget,
} from '#src/objectives/contracts/status-stages.ts';
import {
  objectivesSyncedEventSchema,
  objectivesSyncedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import { StatusStageNotFoundError } from '#src/objectives/errors.ts';
import type { StatusStageRepository } from '#src/objectives/repositories/status-stages/status-stage-repository.ts';

const trackedStatusStageSettingsPropsSchema = z.object({
  statusStages: z.custom<StatusStageRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Where a workspace’s Jira sites and GitHub Projects put each of their tracker’s statuses. */
export interface StatusStageSettings {
  list(props: { workspaceId: string }): Promise<StatusStageLists>;
  /** Chooses the stage for the status, or clears the choice when `stage` is null, and re-stages what is stored. Throws `StatusStageNotFoundError` for a status that is not the workspace’s. */
  change(
    props: StatusStageTarget & {
      workspaceId: string;
      stage: WorkItemStage | null;
    },
  ): Promise<StatusStageLists>;
}

/**
 * Reads and changes the stage mapping. A change re-stages the stored objectives at once and
 * then tells the workspace’s open browsers that the connection’s objectives changed, the same
 * event a read sends, so Objectives shows the new stages without a reload.
 */
export class TrackedStatusStageSettings implements StatusStageSettings {
  private readonly statusStages: StatusStageRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof trackedStatusStageSettingsPropsSchema>) {
    const parsed = trackedStatusStageSettingsPropsSchema.parse(props);
    this.statusStages = parsed.statusStages;
    this.liveEvents = parsed.liveEvents;
  }

  async list(props: { workspaceId: string }): Promise<StatusStageLists> {
    return { lists: await this.statusStages.listFor(props) };
  }

  async change(
    props: StatusStageTarget & {
      workspaceId: string;
      stage: WorkItemStage | null;
    },
  ): Promise<StatusStageLists> {
    const found = await this.statusStages.setOverride(props);
    if (!found) {
      throw new StatusStageNotFoundError({ statusName: props.statusName });
    }
    this.liveEvents.publish({
      type: objectivesSyncedEventType,
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: objectivesSyncedEventSchema.parse({
        connectionId: props.connectionId,
      }),
    });
    return this.list({ workspaceId: props.workspaceId });
  }
}
