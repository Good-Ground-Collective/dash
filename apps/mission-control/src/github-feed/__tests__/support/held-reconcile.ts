import type { ConnectionKind } from '#src/github-feed/contracts/github-records.ts';
import type {
  GithubReconcile,
  StaleConnection,
  SyncOutcome,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Each read waits until the test releases it, so a test can act while a read is running. */
export class HeldReconcile implements GithubReconcile {
  readonly synced: string[] = [];
  /** Owned connections due for a read; none unless a test names them, so a read of one is never a surprise. */
  due: string[] = [];
  guestDue: string[] = [];
  guestIds: string[] = [];
  connectedBy: string | null = null;
  reviewRequested: string[] = [];
  /** Thrown by each look-up of review requests while set. */
  reviewRequestedFailure: Error | null = null;
  /** How often review requests were looked up. */
  reviewRequestedCalls = 0;
  /** How each read ends once released. */
  ending: 'synced' | 'skipped' | 'failed' = 'synced';
  stale: StaleConnection[] = [];
  private readonly holds: PromiseWithResolvers<undefined>[] = [];

  async staleConnections(): Promise<StaleConnection[]> {
    return this.stale;
  }

  /** `due` holds owned connections and `guestDue` guest ones. */
  async dueConnectionIds(
    props: { kinds?: readonly ConnectionKind[] } = {},
  ): Promise<string[]> {
    const { kinds } = props;
    return [
      ...(kinds === undefined || kinds.includes('owned') ? this.due : []),
      ...(kinds === undefined || kinds.includes('guest') ? this.guestDue : []),
    ];
  }

  /** Every person owns `acme`; `guestIds` are their guest connections. */
  async connectionIdsOf(
    props: { kinds?: readonly ConnectionKind[] } = {},
  ): Promise<string[]> {
    const { kinds } = props;
    return [
      ...(kinds === undefined || kinds.includes('owned') ? ['acme'] : []),
      ...(kinds === undefined || kinds.includes('guest') ? this.guestIds : []),
    ];
  }

  async reviewRequestedPullRequestIds(): Promise<string[]> {
    this.reviewRequestedCalls += 1;
    if (this.reviewRequestedFailure !== null) {
      throw this.reviewRequestedFailure;
    }
    return this.reviewRequested;
  }

  async syncConnection(props: { connectionId: string }): Promise<SyncOutcome> {
    const hold = Promise.withResolvers<undefined>();
    this.holds.push(hold);
    this.synced.push(props.connectionId);
    await hold.promise;
    if (this.ending === 'failed') {
      return { status: 'failed', error: 'GitHub is down' };
    }
    if (this.ending === 'skipped') {
      return { status: 'skipped' };
    }
    return {
      status: 'synced',
      connectedBy: this.connectedBy,
      workspaceId: foundingWorkspaceId,
    };
  }

  release(): void {
    for (const hold of this.holds.splice(0)) {
      hold.resolve(undefined);
    }
  }
}
