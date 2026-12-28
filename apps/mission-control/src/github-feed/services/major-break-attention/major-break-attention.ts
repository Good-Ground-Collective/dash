import type {
  BrokenWorkflow,
  OpenMajorBreak,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';

/** Where a connection's broken workflows are raised for the person who watches them, and cleared once they are over. */
export interface MajorBreakAttention {
  /**
   * Makes what is open for the connection match what one read found: raises each
   * broken workflow that has no open item, leaves one that has, and clears each open
   * item `isOver` says is over or whose workflow has had no failing run since
   * `idleBefore`. A workflow that breaks again while its item is open adds nothing.
   */
  replace(props: {
    userId: string;
    connectionId: string;
    workspaceId: string;
    broken: readonly BrokenWorkflow[];
    isOver: (workflow: WatchedWorkflow) => boolean;
    idleBefore: Date;
  }): Promise<void>;
  /** The major breaks the person has open for the connection. */
  open(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<OpenMajorBreak[]>;
}
