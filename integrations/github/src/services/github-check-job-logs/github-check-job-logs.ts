import {
  type CheckJobLogs,
  CheckJobLogsForbiddenError,
  CheckJobLogsRateLimitedError,
  CheckJobNotFoundError,
  type CheckJobQuery,
  checkJobQuerySchema,
  type CheckJobReport,
} from '@dash/integrations-core';
import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import {
  type GithubFailureStatus,
  githubFailureStatusSchema,
} from '#src/services/github-check-job-logs/github-failure-status.ts';
import type { GithubJobCall } from '#src/services/github-check-job-logs/github-job-call.ts';
import {
  type GithubJob,
  githubJobSchema,
  type GithubJobStep,
  type GithubWorkflowRun,
  githubWorkflowRunSchema,
} from '#src/contracts/github-job-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubFailingStepLog } from '#src/services/github-check-job-logs/github-failing-step-log.ts';

const failedConclusions = new Set(['failure', 'timed_out']);
const githubCheckJobLogsPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

/**
 * A job of a workflow run, read as the App's installation: the job and its steps, the run it
 * belongs to, and the log of the first failed step. GitHub's step log endpoint redirects
 * to that step's output, which is sanitized and limited to its last 40 lines. When GitHub
 * answers that endpoint with a 404 or 410, the log of the whole job is read instead and the
 * failing step's lines are cut out of it by step timing and the runner's markers.
 * Rejects as `CheckJobLogs` says: a 404 from GitHub is a missing job, a 403 is the App
 * lacking the Actions read permission, and a 429, or a 403 that carries rate-limit
 * headers, is GitHub limiting the App.
 */
export class GithubCheckJobLogs implements CheckJobLogs {
  private readonly request: GithubRequest;
  private readonly stepLog: GithubFailingStepLog;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: z.input<typeof githubCheckJobLogsPropsSchema>) {
    const { appId, privateKey, request } =
      githubCheckJobLogsPropsSchema.parse(props);
    this.request = request;
    this.stepLog = new GithubFailingStepLog({ request });
    this.auth = createAppAuth({ appId, privateKey, request });
  }

  async read(query: CheckJobQuery): Promise<CheckJobReport> {
    const parsed = checkJobQuerySchema.parse(query);
    const { token } = await this.auth({
      type: 'installation',
      installationId: parsed.installationId,
    });
    const [owner = '', repo = ''] = parsed.repository.split('/');
    const call = { headers: { authorization: `token ${token}` }, owner, repo };

    const job = await this.guarded(parsed, async () => this.job(call, parsed));
    const run = await this.guarded(parsed, async () => this.run(call, job));
    const failing = job.steps.find(({ conclusion }) =>
      failedConclusions.has(conclusion ?? ''),
    );
    const logTail =
      failing === undefined
        ? null
        : await this.guarded(parsed, async () =>
            this.stepLog.tail({ call, query: parsed, job, failing }),
          );

    return GithubCheckJobLogs.report({ job, run, failing, logTail });
  }

  private async job(
    call: GithubJobCall,
    query: CheckJobQuery,
  ): Promise<GithubJob> {
    const { data } = await this.request(
      'GET /repos/{owner}/{repo}/actions/jobs/{job_id}',
      { ...call, job_id: query.jobId },
    );
    return githubJobSchema.parse(data);
  }

  private async run(
    call: GithubJobCall,
    job: GithubJob,
  ): Promise<GithubWorkflowRun> {
    const { data } = await this.request(
      'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
      { ...call, run_id: job.runId },
    );
    return githubWorkflowRunSchema.parse(data);
  }

  /** A 404 from GitHub is a job it doesn't have, and a 403 is the App lacking the permission unless GitHub is rate-limiting it. Any other failure passes through. */
  private async guarded<T>(
    query: CheckJobQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const status = githubFailureStatusSchema.safeParse(error);
      if (status.success && GithubCheckJobLogs.isRateLimit(status.data)) {
        throw new CheckJobLogsRateLimitedError({
          repository: query.repository,
          cause: error,
        });
      }
      if (status.success && status.data.status === 404) {
        throw new CheckJobNotFoundError(query);
      }
      if (status.success && status.data.status === 403) {
        throw new CheckJobLogsForbiddenError({
          repository: query.repository,
          cause: error,
        });
      }
      throw error;
    }
  }

  private static isRateLimit(failure: GithubFailureStatus): boolean {
    if (failure.status === 429) {
      return true;
    }
    const headers = failure.response?.headers ?? {};
    return (
      failure.status === 403 &&
      (headers['retry-after'] !== undefined ||
        String(headers['x-ratelimit-remaining']) === '0')
    );
  }

  private static report(props: {
    job: GithubJob;
    run: GithubWorkflowRun;
    failing: GithubJobStep | undefined;
    logTail: string[] | null;
  }): CheckJobReport {
    const { job, run, failing, logTail } = props;
    return {
      jobName: job.name,
      jobUrl: job.url,
      runNumber: run.number,
      runUrl: run.url,
      branch: run.branch,
      headSha: job.headSha,
      conclusion: job.conclusion,
      commitMessage: run.commitMessage,
      startedAt: job.startedAt,
      steps: job.steps.map((step) => ({
        number: step.number,
        name: step.name,
        conclusion: step.conclusion,
        durationSeconds: GithubCheckJobLogs.seconds(step),
      })),
      failingStep:
        failing === undefined
          ? null
          : { number: failing.number, name: failing.name, logTail },
    };
  }

  private static seconds(step: GithubJob['steps'][number]): number | null {
    if (step.startedAt === null || step.completedAt === null) {
      return null;
    }
    return Math.max(
      0,
      Math.round(
        (Date.parse(step.completedAt) - Date.parse(step.startedAt)) / 1000,
      ),
    );
  }
}
