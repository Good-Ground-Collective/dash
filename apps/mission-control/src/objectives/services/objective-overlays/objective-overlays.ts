import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectivesOverlayChangedEventSchema,
  objectivesOverlayChangedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import type { DroppedField } from '#src/objectives/contracts/orphan-resolution.ts';
import type {
  Overlay,
  OverlayChanges,
} from '#src/objectives/contracts/objectives.ts';
import {
  ObjectiveNotFoundError,
  TrackerOwnsFieldError,
} from '#src/objectives/errors.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type {
  ConnectionObjectives,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

interface Found {
  priority: string | null;
  dueDate: string | null;
  linked: number;
}

export interface ObjectiveOverlays {
  /** Applies `changes` to the workspace's overlay for one of its initiatives or epics, as `userId`, and tells its open pages. */
  edit(props: {
    userId: string;
    workspaceId: string;
    id: string;
    changes: OverlayChanges;
  }): Promise<Overlay>;
}

const trackedObjectiveOverlaysPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  overlays: z.custom<ObjectiveOverlayRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Dash's own fields beside the tracker. Parking is always Dash's; priority, due date and
 * manual progress only while the tracker has none, so the tracker stays the source of truth.
 * Clearing one of them is always allowed, so a value set before the tracker had its own can go.
 */
export class TrackedObjectiveOverlays implements ObjectiveOverlays {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlays: ObjectiveOverlayRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof trackedObjectiveOverlaysPropsSchema>) {
    const parsed = trackedObjectiveOverlaysPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.overlays = parsed.overlays;
    this.liveEvents = parsed.liveEvents;
  }

  async edit(props: {
    userId: string;
    workspaceId: string;
    id: string;
    changes: OverlayChanges;
  }): Promise<Overlay> {
    const connections = await this.reader.recordsFor({
      workspaceId: props.workspaceId,
    });
    const found = TrackedObjectiveOverlays.find({ connections, id: props.id });
    if (found === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }

    const { changes } = props;
    const [owned] = TrackedObjectiveOverlays.trackerOwned({
      found,
      fields: {
        priority: changes.priority ?? null,
        dueDate: changes.dueDate ?? null,
        manualProgress: changes.manualProgress ?? null,
      },
    });
    if (owned !== undefined) {
      throw new TrackerOwnsFieldError({ field: owned });
    }
    const saved = await this.overlays.save({
      workspaceId: props.workspaceId,
      userId: props.userId,
      id: props.id,
      changes,
    });
    this.liveEvents.publish({
      type: objectivesOverlayChangedEventType,
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: objectivesOverlayChangedEventSchema.parse({ nodeId: props.id }),
    });
    return saved;
  }

  /**
   * Which of `fields` that hold a value the target's tracker already sets, in priority, due date,
   * manual progress order.
   */
  static trackerOwned(props: {
    found: Found;
    fields: Omit<Overlay, 'id' | 'parked'>;
  }): DroppedField[] {
    const { found, fields } = props;
    const owned: DroppedField[] = [];
    if (fields.priority !== null && found.priority !== null) {
      owned.push('priority');
    }
    if (fields.dueDate !== null && found.dueDate !== null) {
      owned.push('dueDate');
    }
    if (fields.manualProgress !== null && found.linked > 0) {
      owned.push('manualProgress');
    }
    return owned;
  }

  /** The initiative or epic, its tracker fields and how many epics or tickets are linked to it. */
  static find(props: {
    connections: readonly ConnectionObjectives[];
    id: string;
  }): Found | null {
    for (const { records } of props.connections) {
      const initiative = records.initiatives.find(
        ({ nodeId }) => nodeId === props.id,
      );
      if (initiative !== undefined) {
        return {
          ...initiative,
          linked: records.placements.filter(
            ({ initiativeNodeId }) => initiativeNodeId === props.id,
          ).length,
        };
      }
      const epic = records.epics.find(({ nodeId }) => nodeId === props.id);
      if (epic !== undefined) {
        return {
          ...epic,
          linked: records.tickets.filter(
            ({ epicNodeId }) => epicNodeId === props.id,
          ).length,
        };
      }
    }
    return null;
  }
}
