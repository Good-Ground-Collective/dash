import type { ConnectionKind } from '#src/github-feed/contracts/github-records.ts';
import type {
  GithubReconcile,
  StaleConnection,
  SyncOutcome,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';

/** Each read waits until the test releases it, so a test can act while a read is running. */
export class HeldReconcile implements GithubReconcile {
  readonly synced: string[] = [];
  due = ['acme'];
  guestDue: string[] = [];
  guestIds: string[] = [];
  connectedBy: string | null = null;
  stale: StaleConnection[] = [];
  private readonly holds: PromiseWithResolvers<undefined>[] = [];

  async staleConnections(): Promise<StaleConnection[]> {
    return this.stale;
  }

  /** `due` and `acme` are owned connections; `guestDue` and `guestIds` are guest ones. */
  async dueConnectionIds(
    props: { kinds?: readonly ConnectionKind[] } = {},
  ): Promise<string[]> {
    const { kinds } = props;
    return [
      ...(kinds === undefined || kinds.includes('owned') ? this.due : []),
      ...(kinds === undefined || kinds.includes('guest') ? this.guestDue : []),
    ];
  }

  async connectionIdsOf(
    props: { kinds?: readonly ConnectionKind[] } = {},
  ): Promise<string[]> {
    const { kinds } = props;
    return [
      ...(kinds === undefined || kinds.includes('owned') ? ['acme'] : []),
      ...(kinds === undefined || kinds.includes('guest') ? this.guestIds : []),
    ];
  }

  async syncConnection(props: { connectionId: string }): Promise<SyncOutcome> {
    const hold = Promise.withResolvers<undefined>();
    this.holds.push(hold);
    this.synced.push(props.connectionId);
    await hold.promise;
    return { status: 'synced', connectedBy: this.connectedBy };
  }

  release(): void {
    for (const hold of this.holds.splice(0)) {
      hold.resolve(undefined);
    }
  }
}
