import { DBOS } from '@dbos-inc/dbos-sdk';

import type {
  StaleConnection,
  SyncOutcome,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';

/** What the reconcile workflows tell the logs. */
export class GithubReconcileLog {
  /** A connection that has not been read successfully for a long while. */
  static stale(props: { connection: StaleConnection; now: number }): void {
    const minutes = Math.round(
      (props.now - new Date(props.connection.lastSyncedAt).getTime()) / 60_000,
    );
    DBOS.logger.warn(
      `GitHub connection ${props.connection.connectionId} has not synced for ${minutes} minutes`,
    );
  }

  /** A read that failed, with the message the feed shows for it. */
  static read(props: { connectionId: string; outcome: SyncOutcome }): void {
    if (props.outcome.status === 'failed') {
      DBOS.logger.warn(
        `GitHub reconcile of connection ${props.connectionId} failed: ${props.outcome.error}`,
      );
    }
  }
}
