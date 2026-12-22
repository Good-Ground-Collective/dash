import type { TurnEndLine } from '#src/protocol/contracts/chat/turn-end-line.schema.ts';

/**
 * The spend of one runner life of a chat session, for its `idle` line. The SDK's `total_cost_usd`
 * is cumulative per session and restored on resume, so the cost is the last result's, unchanged.
 * `num_turns` counts one result's own round-trips, so the turn count is the sum over the life's
 * results. Neither is reported before a turn ends.
 */
export class ChatSpend {
  private costUsd: number | undefined;
  private numTurns: number | undefined;

  /** The spend fields of the `idle` line; a field is absent until a result carried it. */
  get fields(): Pick<TurnEndLine, 'costUsd' | 'numTurns'> {
    return { costUsd: this.costUsd, numTurns: this.numTurns };
  }

  /** Records the spend of a turn's result. */
  record(turnEnd: Pick<TurnEndLine, 'costUsd' | 'numTurns'>): void {
    this.costUsd = turnEnd.costUsd;
    if (turnEnd.numTurns !== undefined) {
      this.numTurns = (this.numTurns ?? 0) + turnEnd.numTurns;
    }
  }
}
