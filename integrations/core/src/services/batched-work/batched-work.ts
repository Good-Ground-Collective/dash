/**
 * Runs one provider read per item a few at a time, so a person in many organisations doesn't
 * send the provider the burst its secondary rate limit answers with a refusal.
 */
export class BatchedWork {
  /** How many reads may be in flight at once. */
  static readonly CONCURRENCY = 5;

  /** Results in item order. Each batch of `BatchedWork.CONCURRENCY` finishes before the next starts. */
  static async map<T, R>(props: {
    items: readonly T[];
    work: (item: T) => Promise<R>;
  }): Promise<R[]> {
    const results: R[] = [];
    for (
      let start = 0;
      start < props.items.length;
      start += BatchedWork.CONCURRENCY
    ) {
      const batch = props.items.slice(start, start + BatchedWork.CONCURRENCY);
      results.push(...(await Promise.all(batch.map(props.work))));
    }
    return results;
  }
}
