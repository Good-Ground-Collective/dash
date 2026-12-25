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
  /** Applies `changes` to the person's overlay for one of the workspace's initiatives or epics. */
  edit(props: {
    userId: string;
    workspaceId: string;
    id: string;
    changes: OverlayChanges;
  }): Promise<Overlay>;
}

/**
 * Dash's own fields beside the tracker. Parking is always Dash's; priority, due date and
 * manual progress only while the tracker has none, so the tracker stays the source of truth.
 * Clearing one of them is always allowed, so a value set before the tracker had its own can go.
 */
export class TrackedObjectiveOverlays implements ObjectiveOverlays {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlays: ObjectiveOverlayRepository;

  constructor(props: {
    reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
    overlays: ObjectiveOverlayRepository;
  }) {
    this.reader = props.reader;
    this.overlays = props.overlays;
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
    return this.overlays.save({ userId: props.userId, id: props.id, changes });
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
