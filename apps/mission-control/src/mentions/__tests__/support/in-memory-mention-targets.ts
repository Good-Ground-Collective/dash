import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import type { MentionSyncRepository } from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';

/** What a sync noted about a connection. */
export interface RecordedMentionAttempt {
  connectionId: string;
  outcome: 'success' | 'failure' | 'skip';
  attemptedAt: Date;
  error?: string;
  truncated?: boolean;
  syncedThrough?: Date | null;
  windowStartedAt?: Date | null;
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
    providers: readonly MentionTarget['provider'][];
    limit: number;
  }): Promise<MentionTarget[]> {
    return this.connections
      .filter(
        ({ connectionId, provider }) =>
          props.providers.includes(provider) &&
          (props.connectionId === undefined ||
            connectionId === props.connectionId),
      )
      .slice(0, props.limit);
  }

  async recordSuccess(props: {
    connectionId: string;
    attemptedAt: Date;
    syncedThrough: Date | null;
    truncated: boolean;
    windowStartedAt: Date | null;
  }): Promise<void> {
    this.attempts.push({ ...props, outcome: 'success' });
    const change: Partial<MentionTarget> = {
      lastAttemptedAt: props.attemptedAt,
      windowStartedAt: props.windowStartedAt,
    };
    if (props.syncedThrough !== null) {
      change.lastSyncedAt = props.syncedThrough;
    }
    this.update(props.connectionId, change);
  }

  async recordSkip(props: {
    connectionId: string;
    attemptedAt: Date;
  }): Promise<void> {
    this.attempts.push({ ...props, outcome: 'skip' });
    this.update(props.connectionId, { lastAttemptedAt: props.attemptedAt });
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
