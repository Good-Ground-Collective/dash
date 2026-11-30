import type { OrphanedOverlay } from '#src/objectives/contracts/objective-orphans.ts';
import type { OrphanedObjective } from '#src/objectives/contracts/orphan-resolution.ts';
import type { Overlay } from '#src/objectives/contracts/objectives.ts';
import { InMemoryObjectiveOverlays } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';

interface StoredOrphan {
  userId: string;
  nodeId: string;
  title: string | null;
  url: string | null;
  kind: 'initiative' | 'epic' | null;
  orphanedAt: Date;
  kept: boolean;
}

/**
 * Orphans in memory beside the overlays they belong to, so resolving one changes both the way
 * the tables do. Nothing is orphaned until a test calls `add`; the sweep finds none.
 */
export class InMemoryObjectiveOrphans implements ObjectiveOrphanRepository {
  private readonly orphans: StoredOrphan[] = [];
  private readonly overlays: InMemoryObjectiveOverlays;

  constructor(
    props: { overlays: InMemoryObjectiveOverlays } = {
      overlays: new InMemoryObjectiveOverlays(),
    },
  ) {
    this.overlays = props.overlays;
  }

  async add(props: {
    userId: string;
    nodeId: string;
    title?: string | null;
    orphanedAt: Date;
    overlay: Partial<Omit<Overlay, 'id'>>;
  }): Promise<void> {
    await this.overlays.save({
      userId: props.userId,
      id: props.nodeId,
      changes: props.overlay,
    });
    this.orphans.push({
      userId: props.userId,
      nodeId: props.nodeId,
      title: props.title ?? null,
      url: props.title === undefined ? null : 'https://github.com/acme/app',
      kind: props.title === undefined ? null : 'initiative',
      orphanedAt: props.orphanedAt,
      kept: false,
    });
  }

  async recordMissingNodes(): Promise<OrphanedOverlay[]> {
    return [];
  }

  async removeUnkept(): Promise<{ userId: string; nodeId: string }[]> {
    return [];
  }

  async unkept(): Promise<OrphanedOverlay[]> {
    return [];
  }

  async listFor(props: { userId: string }): Promise<OrphanedObjective[]> {
    const overlays = await this.overlays.listFor(props);
    return this.orphans
      .filter(({ userId }) => userId === props.userId)
      .toSorted(
        (left, right) => right.orphanedAt.getTime() - left.orphanedAt.getTime(),
      )
      .flatMap((orphan) => {
        const overlay = overlays.get(orphan.nodeId);
        return overlay === undefined
          ? []
          : [
              {
                id: orphan.nodeId,
                kind: orphan.kind,
                title: orphan.title,
                url: orphan.url,
                orphanedAt: orphan.orphanedAt.toISOString(),
                kept: orphan.kept,
                overlay: {
                  parked: overlay.parked,
                  manualProgress: overlay.manualProgress,
                  priority: overlay.priority,
                  dueDate: overlay.dueDate,
                },
              },
            ];
      });
  }

  async keep(props: { userId: string; nodeId: string }): Promise<boolean> {
    const orphan = this.find(props);
    if (orphan === undefined) {
      return false;
    }
    orphan.kept = true;
    return true;
  }

  async discard(props: { userId: string; nodeId: string }): Promise<boolean> {
    const orphan = this.find(props);
    if (orphan === undefined) {
      return false;
    }
    this.orphans.splice(this.orphans.indexOf(orphan), 1);
    this.overlays.stored.delete(`${props.userId}/${props.nodeId}`);
    return true;
  }

  async moveOverlay(props: {
    userId: string;
    nodeId: string;
    targetNodeId: string;
    fields: Omit<Overlay, 'id'>;
  }): Promise<Overlay | 'gone' | 'occupied'> {
    if (this.find(props) === undefined) {
      return 'gone';
    }
    if (this.overlays.stored.has(`${props.userId}/${props.targetNodeId}`)) {
      return 'occupied';
    }
    const moved = await this.overlays.save({
      userId: props.userId,
      id: props.targetNodeId,
      changes: props.fields,
    });
    await this.discard(props);
    return moved;
  }

  /** Removes the orphan's row alone, as if another request resolved it after the list was read. */
  vanish(props: { userId: string; nodeId: string }): void {
    const orphan = this.find(props);
    if (orphan !== undefined) {
      this.orphans.splice(this.orphans.indexOf(orphan), 1);
    }
  }

  private find(props: {
    userId: string;
    nodeId: string;
  }): StoredOrphan | undefined {
    return this.orphans.find(
      ({ userId, nodeId }) =>
        userId === props.userId && nodeId === props.nodeId,
    );
  }
}
