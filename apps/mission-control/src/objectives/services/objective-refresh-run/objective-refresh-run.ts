const notStartedStatuses: readonly (string | undefined)[] = [
  'ENQUEUED',
  'DELAYED',
];

/** A read of one connection's objectives, as the refresh sees it once started or found. */
export interface ObjectiveRead {
  readonly workflowID: string;
  status(): Promise<string | undefined>;
  settled(): Promise<void>;
}

/**
 * Starts a read of one connection under the given ID, or returns the read already holding
 * the connection.
 */
export interface ObjectiveReadStarter {
  start(props: { workflowID: string }): Promise<ObjectiveRead>;
  /** Resolves once the connection may be read again, so reads of one connection keep their minimum spacing. */
  untilReadable(): Promise<void>;
}

export interface ObjectiveRefreshRun {
  run(props: { refreshId: string; reads: ObjectiveReadStarter }): Promise<void>;
}

/**
 * One refresh: waits until the connection may be read, then starts a read. When it finds
 * another read already holding the connection, that read may have fetched before the change.
 * Unless that read has not started yet, the refresh waits for it to end, whether it succeeded,
 * failed or already finished, waits until the connection may be read again, and starts exactly
 * one more.
 */
export class FollowUpObjectiveRefreshRun implements ObjectiveRefreshRun {
  async run(props: {
    refreshId: string;
    reads: ObjectiveReadStarter;
  }): Promise<void> {
    const firstID = `${props.refreshId}-read-1`;
    await props.reads.untilReadable();
    const first = await props.reads.start({ workflowID: firstID });
    if (first.workflowID === firstID) {
      return;
    }
    if (notStartedStatuses.includes(await first.status())) {
      return;
    }

    await first.settled();
    await props.reads.untilReadable();
    await props.reads.start({ workflowID: `${props.refreshId}-read-2` });
  }
}
