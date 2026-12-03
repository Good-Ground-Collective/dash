import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

/** One step of a job as `GET /repos/{owner}/{repo}/actions/jobs/{job_id}` lists it. */
export interface GithubJobStep {
  number: number;
  name: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface GithubJob {
  name: string;
  url: string;
  runId: number;
  headSha: string;
  conclusion: string | null;
  startedAt: string | null;
  steps: GithubJobStep[];
}

export interface GithubWorkflowRun {
  number: number;
  url: string;
  branch: string | null;
  commitMessage: string | null;
}

export const githubJobSchema = z
  .object({
    name: z.string().min(1),
    html_url: webUrlSchema,
    run_id: z.int().positive(),
    head_sha: z.string().min(1),
    conclusion: z.string().nullish(),
    started_at: timestampSchema.nullish(),
    steps: z
      .array(
        z.object({
          number: z.int().positive(),
          name: z.string().min(1),
          conclusion: z.string().nullable(),
          started_at: timestampSchema.nullish(),
          completed_at: timestampSchema.nullish(),
        }),
      )
      .nullish(),
  })
  .transform((job): GithubJob => ({
    name: job.name,
    url: job.html_url,
    runId: job.run_id,
    headSha: job.head_sha,
    conclusion: job.conclusion ?? null,
    startedAt: job.started_at ?? null,
    steps: (job.steps ?? []).map((step) => ({
      number: step.number,
      name: step.name,
      conclusion: step.conclusion,
      startedAt: step.started_at ?? null,
      completedAt: step.completed_at ?? null,
    })),
  }));

export const githubWorkflowRunSchema = z
  .object({
    run_number: z.int().positive(),
    html_url: webUrlSchema,
    head_branch: z.string().min(1).nullish(),
    head_commit: z.object({ message: z.string() }).nullish(),
  })
  .transform((run): GithubWorkflowRun => ({
    number: run.run_number,
    url: run.html_url,
    branch: run.head_branch ?? null,
    commitMessage: run.head_commit?.message ?? null,
  }));
