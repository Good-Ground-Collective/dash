/** Bookkeeping that runs once GitHub has answered, which must never replace that answer with its own error. */
export class AfterAnswer {
  /** Runs `work` and drops its failure: the review's outcome is already known, and a lost record or access note cannot change it. */
  static async bestEffort<T>(work: () => Promise<T>): Promise<void> {
    try {
      await work();
    } catch {
      return;
    }
  }
}
