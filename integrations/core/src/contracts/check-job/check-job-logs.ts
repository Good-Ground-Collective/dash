import type {
  CheckJobQuery,
  CheckJobReport,
} from '#src/contracts/check-job/check-job-records.ts';

/**
 * Reads one job of a pipeline run, with the end of the log of the step that failed,
 * through one installation of the provider's app. Rejects with `CheckJobNotFoundError`
 * when the provider has no such job in that repository, and with
 * `CheckJobLogsForbiddenError` when the app was not allowed to read it, and with
 * `CheckJobLogsRateLimitedError` when the provider is limiting the app's calls.
 */
export interface CheckJobLogs {
  read(query: CheckJobQuery): Promise<CheckJobReport>;
}
