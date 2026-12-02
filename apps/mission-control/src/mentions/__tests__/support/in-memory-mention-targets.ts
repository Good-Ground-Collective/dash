import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import type { MentionSyncRepository } from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';

/** What a sync noted about a connection. */
export interface RecordedMentionAttempt {
  connectionId: string;
  outcome: 'success' | 'failure';
  attemptedAt: Date;
  error?: string;
  truncated?: boolean;
}

/** Guest connections in memory, each read as often as the test asks. */
export class InMemoryMentionTargets implements MentionSyncRepository {
  readonly attempts: RecordedMentionAttempt[] = [];
  private readonly connections: MentionTarget[];

  constructor(props: { connections: readonly MentionTarget[] }) {
    this.connections = [...props.connections];
  }

  async targets(props: {
    connectionId?: string;
    limit: number;
  }): Promise<MentionTarget[]> {
    return this.connections
      .filter(
        ({ connectionId }) =>
          props.connectionId === undefined ||
          connectionId === props.connectionId,
      )
      .slice(0, props.limit);
  }

  async recordSuccess(props: {
    connectionId: string;
    attemptedAt: Date;
    truncated: boolean;
  }): Promise<void> {
    this.attempts.push({ ...props, outcome: 'success' });
    this.update(props.connectionId, {
      lastAttemptedAt: props.attemptedAt,
      lastSyncedAt: props.attemptedAt,
    });
  }

  async recordFailure(props: {
    connectionId: string;
    attemptedAt: Date;
    error: string;
  }): Promise<void> {
    this.attempts.push({ ...props, outcome: 'failure' });
    this.update(props.connectionId, { lastAttemptedAt: props.attemptedAt });
  }

  private update(connectionId: string, change: Partial<MentionTarget>): void {
    const index = this.connections.findIndex(
      (connection) => connection.connectionId === connectionId,
    );
    const current = this.connections[index];
    if (current !== undefined) {
      this.connections[index] = { ...current, ...change };
    }
  }
}
