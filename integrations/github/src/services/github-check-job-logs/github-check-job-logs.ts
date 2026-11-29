import {
  type CheckJobLogs,
  CheckJobLogsForbiddenError,
  CheckJobNotFoundError,
  type CheckJobQuery,
  checkJobQuerySchema,
  type CheckJobReport,
} from '@dash/integrations-core';
import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import {
  type GithubJob,
  githubJobSchema,
  type GithubJobStep,
  type GithubWorkflowRun,
  githubWorkflowRunSchema,
} from '#src/contracts/github-job-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubJobLogExcerpt } from '#src/services/github-check-job-logs/github-job-log-excerpt.ts';

const failedConclusions = new Set(['failure', 'timed_out']);
const logGoneStatuses = new Set([404, 410]);

const githubCheckJobLogsPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

interface Call {
  headers: { authorization: string };
  owner: string;
  repo: string;
}

const failureStatusSchema = z.object({ status: z.number() });

const logTextSchema = z.union([
  z.string(),
  z
    .instanceof(ArrayBuffer)
    .transform((bytes) => new TextDecoder().decode(bytes)),
]);

/**
 * A job of a workflow run, read as the App's installation: the job and its steps, the run it
 * belongs to, and the log of the first failed step. GitHub's step log endpoint redirects
 * to that step's output, which is sanitized and limited to its last 40 lines.
 * Rejects as `CheckJobLogs` says: a 404 from GitHub is a missing job and a 403 is the App
 * lacking the Actions read permission.
 */
export class GithubCheckJobLogs implements CheckJobLogs {
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: z.input<typeof githubCheckJobLogsPropsSchema>) {
    const { appId, privateKey, request } =
      githubCheckJobLogsPropsSchema.parse(props);
    this.request = request;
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
    const log =
      failing === undefined
        ? null
        : await this.guarded(parsed, async () =>
            this.log(call, parsed, failing.number),
          );

    return GithubCheckJobLogs.report({ job, run, failing, log });
  }

  private async job(call: Call, query: CheckJobQuery): Promise<GithubJob> {
    const { data } = await this.request(
      'GET /repos/{owner}/{repo}/actions/jobs/{job_id}',
      { ...call, job_id: query.jobId },
    );
    return githubJobSchema.parse(data);
  }

  private async run(call: Call, job: GithubJob): Promise<GithubWorkflowRun> {
    const { data } = await this.request(
      'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
      { ...call, run_id: job.runId },
    );
    return githubWorkflowRunSchema.parse(data);
  }

  private async log(
    call: Call,
    query: CheckJobQuery,
    stepNumber: number,
  ): Promise<string | null> {
    try {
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
    } catch (error) {
      const status = failureStatusSchema.safeParse(error);
      if (status.success && logGoneStatuses.has(status.data.status)) {
        return null;
      }
      throw error;
    }
  }

  /** A 404 from GitHub is a job it doesn't have, and a 403 is the App lacking the permission. Any other failure passes through. */
  private async guarded<T>(
    query: CheckJobQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const status = failureStatusSchema.safeParse(error);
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

  private static report(props: {
    job: GithubJob;
    run: GithubWorkflowRun;
    failing: GithubJobStep | undefined;
    log: string | null;
  }): CheckJobReport {
    const { job, run, failing, log } = props;
    return {
      jobName: job.name,
      jobUrl: job.url,
      runNumber: run.number,
      runUrl: run.url,
      branch: run.branch,
      headSha: job.headSha,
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
          : {
              number: failing.number,
              name: failing.name,
              logTail: log === null ? null : GithubJobLogExcerpt.tail({ log }),
            },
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
