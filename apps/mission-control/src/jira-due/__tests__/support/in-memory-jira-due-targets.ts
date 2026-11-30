import type { JiraDueTarget } from '#src/jira-due/contracts/jira-due-target.ts';
import type { JiraDueTargetRepository } from '#src/jira-due/repositories/jira-due-targets/jira-due-target-repository.ts';

/** What a sync noted about a connection. */
export interface RecordedJiraDueAttempt {
  connectionId: string;
  outcome: 'success' | 'failure';
  attemptedAt: Date;
  error?: string;
  truncated?: boolean;
  rateLimitedUntil?: Date | undefined;
}

/** Jira connections in memory, each read as often as the test asks and paused as the Drizzle repository pauses it. */
export class InMemoryJiraDueTargets implements JiraDueTargetRepository {
  readonly attempts: RecordedJiraDueAttempt[] = [];
  private readonly connections: JiraDueTarget[];

  constructor(props: { connections: readonly JiraDueTarget[] }) {
    this.connections = [...props.connections];
  }

  async targets(props: {
    connectionId?: string;
    limit: number;
  }): Promise<JiraDueTarget[]> {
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
      rateLimitedUntil: null,
    });
  }

  async recordFailure(props: {
    connectionId: string;
    attemptedAt: Date;
    error: string;
    rateLimitedUntil?: Date | undefined;
  }): Promise<void> {
    this.attempts.push({ ...props, outcome: 'failure' });
    this.update(props.connectionId, {
      lastAttemptedAt: props.attemptedAt,
      rateLimitedUntil: props.rateLimitedUntil ?? null,
    });
  }

  private update(connectionId: string, change: Partial<JiraDueTarget>): void {
    const index = this.connections.findIndex(
      (connection) => connection.connectionId === connectionId,
    );
    const current = this.connections[index];
    if (current !== undefined) {
      this.connections[index] = { ...current, ...change };
    }
  }
}
