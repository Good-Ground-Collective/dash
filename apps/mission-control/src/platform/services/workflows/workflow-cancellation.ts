import { Error as DbosErrors } from '@dbos-inc/dbos-sdk';

/** Tells a cancelled workflow from one that failed, so work that only logs its failures still lets a cancellation stop the run. */
export class WorkflowCancellation {
  static is(cause: unknown): boolean {
    return (
      cause instanceof DbosErrors.DBOSWorkflowCancelledError ||
      cause instanceof DbosErrors.DBOSAwaitedWorkflowCancelledError
    );
  }
}
