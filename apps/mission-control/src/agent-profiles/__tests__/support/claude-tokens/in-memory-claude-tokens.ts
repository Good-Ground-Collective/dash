import type { KeptReading } from '#src/agent-profiles/contracts/claude-rate-limit-reading.ts';
import type {
  ClaudeTokenKey,
  ClaudeTokenRepository,
  SealedClaudeTokenValue,
  StoredClaudeToken,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

/** Claude tokens held in memory, oldest first. */
export class InMemoryClaudeTokens implements ClaudeTokenRepository {
  private readonly rows = new Map<string, StoredClaudeToken>();

  async list(props: { ownerUserId: string }): Promise<StoredClaudeToken[]> {
    return [...this.rows.values()]
      .filter((row) => row.ownerUserId === props.ownerUserId)
      .map((row) => structuredClone(row));
  }

  async get(key: ClaudeTokenKey): Promise<StoredClaudeToken | null> {
    const row = this.row(key);
    return row === undefined ? null : structuredClone(row);
  }

  async find(props: { id: string }): Promise<StoredClaudeToken | null> {
    const row = this.rows.get(props.id);
    return row === undefined ? null : structuredClone(row);
  }

  async create(
    props: ClaudeTokenKey & SealedClaudeTokenValue & { label: string },
  ): Promise<StoredClaudeToken> {
    const now = new Date();
    const row: StoredClaudeToken = {
      ...props,
      brokenAt: null,
      brokenReason: null,
      valueReplacedAt: null,
      fiveHourUtilization: null,
      fiveHourResetsAt: null,
      rateLimitStatus: null,
      observedAt: null,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(row.id, row);
    return structuredClone(row);
  }

  async rename(
    props: ClaudeTokenKey & { label: string },
  ): Promise<StoredClaudeToken | null> {
    return this.change(props, { label: props.label });
  }

  async replaceValue(
    props: ClaudeTokenKey & SealedClaudeTokenValue,
  ): Promise<StoredClaudeToken | null> {
    return this.change(props, {
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
      brokenAt: null,
      brokenReason: null,
      valueReplacedAt: new Date(),
    });
  }

  async remove(key: ClaudeTokenKey): Promise<boolean> {
    return this.row(key) !== undefined && this.rows.delete(key.id);
  }

  async recordReading(props: {
    id: string;
    reading: KeptReading;
  }): Promise<StoredClaudeToken | null> {
    const row = this.rows.get(props.id);
    if (
      row === undefined ||
      (row.observedAt !== null && row.observedAt >= props.reading.observedAt)
    ) {
      return null;
    }
    Object.assign(row, props.reading);
    return structuredClone(row);
  }

  async markBroken(props: {
    id: string;
    reason: string;
    at: Date;
    claimedAt: Date;
  }): Promise<StoredClaudeToken | null> {
    const row = this.rows.get(props.id);
    if (
      row === undefined ||
      (row.valueReplacedAt !== null && row.valueReplacedAt > props.claimedAt)
    ) {
      return null;
    }
    Object.assign(row, { brokenAt: props.at, brokenReason: props.reason });
    return structuredClone(row);
  }

  /** Writes what a run records about a token: that it broke, or what its rate limit read. */
  record(props: { id: string; changes: Partial<StoredClaudeToken> }): void {
    const row = this.rows.get(props.id);
    if (row !== undefined) {
      Object.assign(row, props.changes);
    }
  }

  private change(
    key: ClaudeTokenKey,
    changes: Partial<StoredClaudeToken>,
  ): StoredClaudeToken | null {
    const row = this.row(key);
    if (row === undefined) {
      return null;
    }
    Object.assign(row, changes, { updatedAt: new Date() });
    return structuredClone(row);
  }

  private row(key: ClaudeTokenKey): StoredClaudeToken | undefined {
    const row = this.rows.get(key.id);
    return row?.ownerUserId === key.ownerUserId ? row : undefined;
  }
}
