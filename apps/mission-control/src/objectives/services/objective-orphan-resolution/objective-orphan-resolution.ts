import { z } from 'zod';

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
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import { TrackedObjectiveOverlays } from '#src/objectives/services/objective-overlays/objective-overlays.ts';

const objectiveOrphanResolutionPropsSchema = z.object({
  orphans: z.custom<ObjectiveOrphanRepository>(),
  overlays: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  attention: z.custom<ObjectiveAttention>(),
});

export interface ObjectiveOrphanResolution {
  /** The person's orphans, newest first. */
  list(props: { userId: string }): Promise<OrphanedObjective[]>;
  /** Carries out the person's choice for one orphan and withdraws its request for attention. */
  resolve(props: {
    userId: string;
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved>;
}

/**
 * What a person can do with an overlay whose objective left their trackers: delete it, keep
 * it as it is for good, or move it to another initiative or epic. A move leaves behind each
 * field the target's tracker already sets, because Dash only holds those while the tracker has
 * none, and names what it left.
 */
export class TrackedObjectiveOrphanResolution implements ObjectiveOrphanResolution {
  private readonly orphans: ObjectiveOrphanRepository;
  private readonly overlays: Pick<ObjectiveOverlayRepository, 'listFor'>;
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly attention: ObjectiveAttention;

  constructor(props: z.input<typeof objectiveOrphanResolutionPropsSchema>) {
    const parsed = objectiveOrphanResolutionPropsSchema.parse(props);
    this.orphans = parsed.orphans;
    this.overlays = parsed.overlays;
    this.reader = parsed.reader;
    this.attention = parsed.attention;
  }

  async list(props: { userId: string }): Promise<OrphanedObjective[]> {
    return this.orphans.listFor(props);
  }

  async resolve(props: {
    userId: string;
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved> {
    const { userId, nodeId, resolution } = props;
    const orphan = (await this.orphans.listFor({ userId })).find(
      ({ id }) => id === nodeId,
    );
    if (orphan === undefined) {
      throw await this.gone({ userId, nodeId });
    }

    let resolved: OrphanResolved = { overlay: null, droppedFields: [] };
    if (resolution.action === 'delete') {
      if (!(await this.orphans.discard({ userId, nodeId }))) {
        throw await this.gone({ userId, nodeId });
      }
    } else if (resolution.action === 'keep') {
      if (!(await this.orphans.keep({ userId, nodeId }))) {
        throw await this.gone({ userId, nodeId });
      }
    } else {
      resolved = await this.reparent({
        userId,
        orphan,
        targetNodeId: resolution.targetNodeId,
      });
    }

    await this.attention.clear({ userId, nodeId });
    return resolved;
  }

  /** Withdraws any request still open for an orphan that is gone, so a retry after a failed clear settles it, then answers the not-found error to throw. */
  private async gone(props: {
    userId: string;
    nodeId: string;
  }): Promise<OrphanNotFoundError> {
    await this.attention.clear(props);
    return new OrphanNotFoundError({ nodeId: props.nodeId });
  }

  private async reparent(props: {
    userId: string;
    orphan: OrphanedObjective;
    targetNodeId: string;
  }): Promise<OrphanResolved> {
    const { userId, orphan, targetNodeId } = props;
    const connections = await this.reader.recordsFor({ connectedBy: userId });
    const target = TrackedObjectiveOverlays.find({
      connections,
      id: targetNodeId,
    });
    if (target === null) {
      throw new ObjectiveNotFoundError({ id: targetNodeId });
    }
    if ((await this.overlays.listFor({ userId })).has(targetNodeId)) {
      throw new OverlayAlreadyOnTargetError({ targetNodeId });
    }

    const { overlay } = orphan;
    const droppedFields = TrackedObjectiveOverlays.trackerOwned({
      found: target,
      fields: overlay,
    });

    const moved = await this.orphans.moveOverlay({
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
      throw await this.gone({ userId, nodeId: orphan.id });
    }
    if (moved === 'occupied') {
      throw new OverlayAlreadyOnTargetError({ targetNodeId });
    }
    return { overlay: moved, droppedFields };
  }
}
