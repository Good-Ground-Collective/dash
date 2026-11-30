/**
 * How objectives ask a person to look at one of their objectives. Raising for an objective
 * that is already raised does nothing, and clearing one that isn't raised does nothing.
 */
export interface ObjectiveAttention {
  /** Asks `userId` to decide what to do with the objective's overlay. */
  raise(props: {
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<void>;
  /** Withdraws the request once the overlay is settled or gone. */
  clear(props: { userId: string; nodeId: string }): Promise<void>;
}
