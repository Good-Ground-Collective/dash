import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectivesOverlayChangedEventSchema,
  objectivesOverlayChangedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import type {
  OrphanedObjective,
  OrphanResolution,
  OrphanResolved,
} from '#src/objectives/contracts/orphan-resolution.ts';
import {
  ObjectiveNotFoundError,
  OrphanNotFoundError,
  OverlayAlreadyOnTargetError,
} from '#src/objectives/errors.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { TrackedObjectiveOverlays } from '#src/objectives/services/objective-overlays/objective-overlays.ts';

const objectiveOrphanResolutionPropsSchema = z.object({
  orphans: z.custom<ObjectiveOrphanRepository>(),
  overlays: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface ObjectiveOrphanResolution {
  /** The workspace's orphans, newest first. */
  list(props: { workspaceId: string }): Promise<OrphanedObjective[]>;
  /** Carries out a member's choice for one of the workspace's orphans and tells its open pages. */
  resolve(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved>;
}

/**
 * What a member can do with an overlay whose objective left the workspace's trackers: delete it, keep
 * it as it is for good, or move it to another initiative or epic. A move leaves behind each
 * field the target's tracker already sets, because Dash only holds those while the tracker has
 * none, and names what it left.
 */
export class TrackedObjectiveOrphanResolution implements ObjectiveOrphanResolution {
  private readonly orphans: ObjectiveOrphanRepository;
  private readonly overlays: Pick<ObjectiveOverlayRepository, 'listFor'>;
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof objectiveOrphanResolutionPropsSchema>) {
    const parsed = objectiveOrphanResolutionPropsSchema.parse(props);
    this.orphans = parsed.orphans;
    this.overlays = parsed.overlays;
    this.reader = parsed.reader;
    this.liveEvents = parsed.liveEvents;
  }

  async list(props: { workspaceId: string }): Promise<OrphanedObjective[]> {
    return this.orphans.listFor(props);
  }

  async resolve(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved> {
    const { userId, workspaceId, nodeId, resolution } = props;
    const orphan = (await this.orphans.listFor({ workspaceId })).find(
      ({ id }) => id === nodeId,
    );
    if (orphan === undefined) {
      throw new OrphanNotFoundError({ nodeId });
    }

    let resolved: OrphanResolved = { overlay: null, droppedFields: [] };
    if (resolution.action === 'delete') {
      if (!(await this.orphans.discard({ workspaceId, nodeId }))) {
        throw new OrphanNotFoundError({ nodeId });
      }
    } else if (resolution.action === 'keep') {
      if (!(await this.orphans.keep({ workspaceId, userId, nodeId }))) {
        throw new OrphanNotFoundError({ nodeId });
      }
    } else {
      resolved = await this.reparent({
        userId,
        workspaceId,
        orphan,
        targetNodeId: resolution.targetNodeId,
      });
    }

    this.announce({
      workspaceId,
      nodeId:
        resolution.action === 'reparent' ? resolution.targetNodeId : nodeId,
    });
    return resolved;
  }

  private announce(props: { workspaceId: string; nodeId: string }): void {
    this.liveEvents.publish({
      type: objectivesOverlayChangedEventType,
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: objectivesOverlayChangedEventSchema.parse({ nodeId: props.nodeId }),
    });
  }

  private async reparent(props: {
    userId: string;
    workspaceId: string;
    orphan: OrphanedObjective;
    targetNodeId: string;
  }): Promise<OrphanResolved> {
    const { userId, workspaceId, orphan, targetNodeId } = props;
    const connections = await this.reader.recordsFor({ workspaceId });
    const target = TrackedObjectiveOverlays.find({
      connections,
      id: targetNodeId,
    });
    if (target === null) {
      throw new ObjectiveNotFoundError({ id: targetNodeId });
    }
    if ((await this.overlays.listFor({ workspaceId })).has(targetNodeId)) {
      throw new OverlayAlreadyOnTargetError({ targetNodeId });
    }

    const { overlay } = orphan;
    const droppedFields = TrackedObjectiveOverlays.trackerOwned({
      found: target,
      fields: overlay,
    });

    const moved = await this.orphans.moveOverlay({
      workspaceId,
      userId,
      nodeId: orphan.id,
      targetNodeId,
      fields: {
        parked: overlay.parked,
        priority: droppedFields.includes('priority') ? null : overlay.priority,
        dueDate: droppedFields.includes('dueDate') ? null : overlay.dueDate,
        manualProgress: droppedFields.includes('manualProgress')
          ? null
          : overlay.manualProgress,
      },
    });
    if (moved === 'gone') {
      throw new OrphanNotFoundError({ nodeId: orphan.id });
    }
    if (moved === 'occupied') {
      throw new OverlayAlreadyOnTargetError({ targetNodeId });
    }
    return { overlay: moved, droppedFields };
  }
}
