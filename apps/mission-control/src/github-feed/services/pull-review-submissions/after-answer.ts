import { DBOS } from '@dbos-inc/dbos-sdk';

/** Bookkeeping that runs once GitHub has answered, which must never replace that answer with its own error. */
export class AfterAnswer {
  /** Runs `work` and drops its failure, logging it under `step`: the review's outcome is already known, and a lost record or refresh cannot change it. */
  static async bestEffort<T>(
    step: string,
    work: () => T | Promise<T>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      DBOS.logger.warn(`After a posted review, failed to ${step}: ${reason}`);
    }
  }
}
