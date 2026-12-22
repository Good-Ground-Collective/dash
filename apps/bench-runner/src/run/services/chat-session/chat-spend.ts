import type { TurnEndLine } from '#src/protocol/contracts/chat/turn-end-line.schema.ts';

/**
 * The spend of one runner life of a chat session, for its `idle` line. The SDK's `total_cost_usd`
 * is cumulative per session and restored on resume, so the cost is the latest one reported, unchanged.
 * `num_turns` counts one result's own round-trips, so the turn count is the sum over the life's
 * results. Neither is reported before a turn ends.
 */
export class ChatSpend {
  private costUsd: number | undefined;
  private numTurns: number | undefined;

  /** The spend fields of the `idle` line; cost is the latest reported, turns the sum; a field is absent until a result carried it. */
  get fields(): Pick<TurnEndLine, 'costUsd' | 'numTurns'> {
    return { costUsd: this.costUsd, numTurns: this.numTurns };
  }

  /** Keeps the latest cost a result reported (the last known one when it has none) and adds its turns. */
  record(turnEnd: Pick<TurnEndLine, 'costUsd' | 'numTurns'>): void {
    this.costUsd = turnEnd.costUsd ?? this.costUsd;
    if (turnEnd.numTurns !== undefined) {
      this.numTurns = (this.numTurns ?? 0) + turnEnd.numTurns;
    }
  }
}
