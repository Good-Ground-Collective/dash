import { z } from 'zod';

import { webUrlSchema } from '#src/contracts/activity-feed-records.ts';

export const checkJobQuerySchema = z.object({
  installationId: z.string().min(1),
  repository: z
    .string()
    .regex(/^[^/\s]+\/[^/\s]+$/u)
    .describe('The repository’s full name, such as `acme/app`.'),
  jobId: z.int().positive().describe('The provider’s id of the job.'),
});

export const checkJobStepSchema = z.object({
  number: z.int().positive(),
  name: z.string().min(1),
  conclusion: z
    .string()
    .nullable()
    .describe(
      'How the step ended, as the provider words it, such as `success`, `failure` or `skipped`. Null while it has not finished.',
    ),
  durationSeconds: z
    .int()
    .nonnegative()
    .nullable()
    .describe('Null while the step has not finished or never started.'),
});

export const checkJobFailingStepSchema = z.object({
  number: z.int().positive(),
  name: z.string().min(1),
  logTail: z
    .array(z.string())
    .nullable()
    .describe(
      'The last lines of the step’s log with escape codes and timestamps removed, secrets still masked as the provider masks them. Null when the provider no longer keeps the log.',
    ),
});

export const checkJobReportSchema = z.object({
  jobName: z.string().min(1),
  jobUrl: webUrlSchema.describe(
    'Opens the job, and its full log, on the provider.',
  ),
  runNumber: z.int().positive(),
  runUrl: webUrlSchema,
  branch: z.string().min(1).nullable(),
  headSha: z.string().min(1),
  commitMessage: z
    .string()
    .nullable()
    .describe('The head commit’s message. Null when the provider gives none.'),
  startedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the job started. Null while it is queued.'),
  conclusion: z
    .string()
    .nullable()
    .describe(
      'How the job as a whole ended, as the provider words it, such as `failure`, `cancelled` or `timed_out`. Null while it has not finished.',
    ),
  steps: z.array(checkJobStepSchema),
  failingStep: checkJobFailingStepSchema
    .nullable()
    .describe(
      'The first step that failed. Null when no step did, as when the job was cancelled before one failed.',
    ),
});

export type CheckJobQuery = z.infer<typeof checkJobQuerySchema>;
export type CheckJobStep = z.infer<typeof checkJobStepSchema>;
export type CheckJobFailingStep = z.infer<typeof checkJobFailingStepSchema>;
export type CheckJobReport = z.infer<typeof checkJobReportSchema>;
