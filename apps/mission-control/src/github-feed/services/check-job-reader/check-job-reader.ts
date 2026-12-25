import {
  type CheckJobLogs,
  CheckJobLogsForbiddenError,
  CheckJobLogsRateLimitedError,
  CheckJobNotFoundError,
  type CheckJobReport,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  CheckJobUnknownError,
  CheckLogsForbiddenError,
  CheckLogsRateLimitedError,
} from '#src/github-feed/errors.ts';
import type { CheckJobRepository } from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import {
  excerptlessReportLifetimeMs,
  JobReportCache,
  jobReportLifetimeMs,
} from '#src/github-feed/services/check-job-reader/job-report-cache.ts';

export interface CheckJobReader {
  /** Rejects with `CheckJobUnknownError` for a job outside the workspace's connections, `CheckLogsForbiddenError` when the App may not read it, and `CheckLogsRateLimitedError` when GitHub is limiting the App. */
  read(props: { workspaceId: string; jobId: number }): Promise<CheckJobReport>;
}

const installedCheckJobReaderPropsSchema = z.object({
  jobs: z.custom<CheckJobRepository>(),
  logs: z
    .custom<CheckJobLogs>()
    .nullable()
    .describe('Null when the GitHub App is not configured.'),
});

/**
 * A failing check's Actions job, read from GitHub when someone opens it. Only jobs of a
 * repository one of the workspace's connections reads are read, with that connection's
 * installation, and every request is checked that way even when the report is already held.
 * A report whose failing step has no log excerpt is held for one minute only: reopening the
 * check within that minute does not repeat GitHub's reads, and a step log GitHub publishes
 * late still appears after it.
 */
export class InstalledCheckJobReader implements CheckJobReader {
  private readonly jobs: CheckJobRepository;
  private readonly logs: CheckJobLogs | null;
  private readonly cache = new JobReportCache();

  constructor(props: z.input<typeof installedCheckJobReaderPropsSchema>) {
    const valid = installedCheckJobReaderPropsSchema.parse(props);
    this.jobs = valid.jobs;
    this.logs = valid.logs;
  }

  async read(props: {
    workspaceId: string;
    jobId: number;
  }): Promise<CheckJobReport> {
    const target = await this.jobs.checkJobFor({
      workspaceId: props.workspaceId,
      jobId: props.jobId,
    });
    if (target === null || this.logs === null) {
      throw new CheckJobUnknownError({ jobId: props.jobId });
    }

    const held = this.cache.get(props.jobId);
    if (held !== null) {
      return held;
    }

    try {
      const report = await this.logs.read({
        installationId: target.installationId,
        repository: target.repository,
        jobId: props.jobId,
      });
      const lacksExcerpt =
        report.failingStep !== null && report.failingStep.logTail === null;
      this.cache.set({
        jobId: props.jobId,
        report,
        lifetimeMs: lacksExcerpt
          ? excerptlessReportLifetimeMs
          : jobReportLifetimeMs,
      });
      return report;
    } catch (error) {
      if (error instanceof CheckJobNotFoundError) {
        throw new CheckJobUnknownError({ jobId: props.jobId });
      }
      if (error instanceof CheckJobLogsForbiddenError) {
        throw new CheckLogsForbiddenError({ cause: error });
      }
      if (error instanceof CheckJobLogsRateLimitedError) {
        throw new CheckLogsRateLimitedError({ cause: error });
      }
      throw error;
    }
  }
}
