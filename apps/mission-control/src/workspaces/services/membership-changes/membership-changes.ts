import { MembershipListenersFailedError } from '#src/workspaces/errors.ts';

/** People who are no longer in a workspace, because they left it, were removed or it was deleted. */
export interface Departure {
  workspaceId: string;
  userIds: readonly string[];
}

export type DepartureListener = (departure: Departure) => Promise<void>;

/** Tells the parts of Mission Control that hold something for a person that they left a workspace. It is told after the change is stored, so a listener must be safe to repeat. */
export interface MembershipChanges {
  /** Runs every listener and waits for them all. Rejects with `MembershipListenersFailedError` once all have settled, when any of them failed. */
  departed(departure: Departure): Promise<void>;
  onDeparture(listener: DepartureListener): void;
}

/** Listeners in this process. A multi-instance deploy needs a shared channel, as live events do. */
export class InProcessMembershipChanges implements MembershipChanges {
  private readonly listeners: DepartureListener[] = [];

  async departed(departure: Departure): Promise<void> {
    const results = await Promise.allSettled(
      this.listeners.map(async (listener) => listener(departure)),
    );

    const failures = results.flatMap<unknown>((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    );
    if (failures.length > 0) {
      throw new MembershipListenersFailedError(failures);
    }
  }

  onDeparture(listener: DepartureListener): void {
    this.listeners.push(listener);
  }
}
