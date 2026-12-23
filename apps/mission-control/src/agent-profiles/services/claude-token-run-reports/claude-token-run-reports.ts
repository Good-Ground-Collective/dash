import { z } from 'zod';

import {
  keptReadingSchema,
  type ReportedRateLimit,
} from '#src/agent-profiles/contracts/claude-rate-limit-reading.ts';
import type {
  ClaudeTokenRepository,
  StoredClaudeToken,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { ClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';

const storedClaudeTokenRunReportsPropsSchema = z.object({
  tokens:
    z.custom<Pick<ClaudeTokenRepository, 'recordReading' | 'markBroken'>>(),
  updates: z.custom<ClaudeTokenUpdates>(),
});

/** What runs report about the token they draw on: rate-limit readings and refusals. Each change is announced to the token's owner. */
export interface ClaudeTokenRunReports {
  /** Keeps a five-hour reading, or a rejection by any limit, newer than the one held. Any other reading is dropped. */
  record(props: {
    claudeTokenId: string;
    reading: ReportedRateLimit;
  }): Promise<void>;
  /** Claude refused the token of a run claimed at `claimedAt`, so no run picks it until its owner adds it again. A value added after that claim is left alone. */
  markBroken(props: {
    claudeTokenId: string;
    reason: string;
    at: Date;
    claimedAt: Date;
  }): Promise<void>;
}

export class StoredClaudeTokenRunReports implements ClaudeTokenRunReports {
  private readonly tokens: Pick<
    ClaudeTokenRepository,
    'recordReading' | 'markBroken'
  >;
  private readonly updates: ClaudeTokenUpdates;

  constructor(props: z.input<typeof storedClaudeTokenRunReportsPropsSchema>) {
    const parsed = storedClaudeTokenRunReportsPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.updates = parsed.updates;
  }

  async record(props: {
    claudeTokenId: string;
    reading: ReportedRateLimit;
  }): Promise<void> {
    const reading = keptReadingSchema.safeParse(props.reading);
    if (!reading.success) {
      return;
    }
    this.announce(
      await this.tokens.recordReading({
        id: props.claudeTokenId,
        reading: reading.data,
      }),
    );
  }

  async markBroken(props: {
    claudeTokenId: string;
    reason: string;
    at: Date;
    claimedAt: Date;
  }): Promise<void> {
    this.announce(
      await this.tokens.markBroken({
        id: props.claudeTokenId,
        reason: props.reason,
        at: props.at,
        claimedAt: props.claimedAt,
      }),
    );
  }

  private announce(changed: StoredClaudeToken | null): void {
    if (changed !== null) {
      this.updates.announce({
        userId: changed.ownerUserId,
        claudeTokenId: changed.id,
      });
    }
  }
}
