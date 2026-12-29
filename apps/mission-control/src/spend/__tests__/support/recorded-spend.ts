/** Adds up spend a fake repository holds. */
export class RecordedSpend {
  static total(
    recorded: readonly { spentAt: Date; costMicroUsd: number }[],
    since: Date,
  ): number {
    return recorded
      .filter(({ spentAt }) => spentAt >= since)
      .reduce((total, { costMicroUsd }) => total + costMicroUsd, 0);
  }
}
