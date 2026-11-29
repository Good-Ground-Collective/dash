import type { CheckJobQuery } from '@dash/integrations-core';
import { z } from 'zod';

import { githubFailureStatusSchema } from '#src/services/github-check-job-logs/github-failure-status.ts';
import type { GithubJobCall } from '#src/services/github-check-job-logs/github-job-call.ts';
import type {
  GithubJob,
  GithubJobStep,
} from '#src/contracts/github-job-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubJobLogExcerpt } from '#src/services/github-check-job-logs/github-job-log-excerpt.ts';
import { GithubWholeJobLogExcerpt } from '#src/services/github-check-job-logs/github-whole-job-log-excerpt.ts';

const logGoneStatuses = new Set([404, 410]);

const githubFailingStepLogPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

const logTextSchema = z.union([
  z.string(),
  z
    .instanceof(ArrayBuffer)
    .transform((bytes) => new TextDecoder().decode(bytes)),
]);

/**
 * The end of the log of a job's failing step. The step's own log is read first. When GitHub
 * answers that with a 404 or 410, the log of the whole job is read and the step's lines are
 * cut out of it by step timing and the runner's markers. Null when GitHub keeps neither, when
 * the step has no recorded start or end (the whole job's log is then not requested), or when
 * no line can be attributed to the step. Any other refusal rejects as GitHub gave it.
 */
export class GithubFailingStepLog {
  private readonly request: GithubRequest;

  constructor(props: z.input<typeof githubFailingStepLogPropsSchema>) {
    this.request = githubFailingStepLogPropsSchema.parse(props).request;
  }

  async tail(props: {
    call: GithubJobCall;
    query: CheckJobQuery;
    job: GithubJob;
    failing: GithubJobStep;
  }): Promise<string[] | null> {
    const { call, query, job, failing } = props;
    const stepLog = await this.stepLog(call, query, failing.number);
    if (stepLog !== null) {
      return GithubJobLogExcerpt.tail({ log: stepLog });
    }

    if (failing.startedAt === null || failing.completedAt === null) {
      return null;
    }

    const jobLog = await this.jobLog(call, query);
    if (jobLog === null) {
      return null;
    }

    const index = job.steps.indexOf(failing);
    return GithubWholeJobLogExcerpt.tail({
      log: jobLog,
      step: failing,
      previousStep: job.steps
        .slice(0, index)
        .findLast((step) => step.completedAt !== null),
      nextStep: job.steps
        .slice(index + 1)
        .find((step) => step.startedAt !== null),
    });
  }

  private async stepLog(
    call: GithubJobCall,
    query: CheckJobQuery,
    stepNumber: number,
  ): Promise<string | null> {
    return GithubFailingStepLog.unlessGone(async () => {
      const { data } = await this.request(
        'GET /repos/{owner}/{repo}/actions/jobs/{job_id}/steps/{step_number}/logs',
        {
          ...call,
          headers: { ...call.headers, 'x-github-api-version': '2026-03-10' },
          job_id: query.jobId,
          step_number: stepNumber,
        },
      );
      return logTextSchema.parse(data);
    });
  }

  private async jobLog(
    call: GithubJobCall,
    query: CheckJobQuery,
  ): Promise<string | null> {
    return GithubFailingStepLog.unlessGone(async () => {
      const { data } = await this.request(
        'GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs',
        { ...call, job_id: query.jobId },
      );
      return logTextSchema.parse(data);
    });
  }

  private static async unlessGone(
    read: () => Promise<string>,
  ): Promise<string | null> {
    try {
      return await read();
    } catch (error) {
      const status = githubFailureStatusSchema.safeParse(error);
      if (status.success && logGoneStatuses.has(status.data.status)) {
        return null;
      }
      throw error;
    }
  }
}
