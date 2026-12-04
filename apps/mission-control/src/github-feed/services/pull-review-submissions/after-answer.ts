import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

/** Where a dropped bookkeeping failure is reported. */
export interface BookkeepingLogger {
  warn(message: string): void;
}

const afterAnswerPropsSchema = z.object({
  logger: z
    .custom<BookkeepingLogger>()
    .default(() => ({ warn: (message) => DBOS.logger.warn(message) })),
});

/** Bookkeeping that runs once GitHub has answered, which must never replace that answer with its own error. */
export class AfterAnswer {
  private readonly logger: BookkeepingLogger;

  constructor(props: z.input<typeof afterAnswerPropsSchema> = {}) {
    this.logger = afterAnswerPropsSchema.parse(props).logger;
  }

  /** Runs `work` and drops its failure, reporting it under `step`: the review's outcome is already known, and a lost record, a refresh or the report itself cannot change it. */
  async bestEffort<T>(step: string, work: () => T | Promise<T>): Promise<void> {
    try {
      await work();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.report(`After a posted review, failed to ${step}: ${reason}`);
    }
  }

  /** Reports a dropped failure; a logger that throws is as droppable as the failure it was told about. */
  private report(message: string): void {
    try {
      this.logger.warn(message);
    } catch {
      return;
    }
  }
}
