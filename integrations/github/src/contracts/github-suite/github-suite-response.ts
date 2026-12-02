import type { ActivityRun } from '@dash/integrations-core';
import { z } from 'zod';

const failedConclusions = new Map<string, ActivityRun['conclusion']>([
  ['FAILURE', 'failure'],
  ['TIMED_OUT', 'timed_out'],
  ['STARTUP_FAILURE', 'startup_failure'],
]);

const githubSuiteSchema = z.object({
  conclusion: z.string().nullable(),
  workflowRun: z
    .object({
      id: z.string().min(1),
      runNumber: z.int().positive(),
      url: z.url(),
      event: z.string().min(1),
      updatedAt: z.iso.datetime({ offset: true }),
      workflow: z.object({ name: z.string().min(1) }),
    })
    .nullable(),
});

/** A check suite as the workflow run that failed, or `null` when it did not fail or is not a workflow run. */
export const githubFailedSuiteSchema = githubSuiteSchema.transform((suite) => {
  const conclusion =
    suite.conclusion === null
      ? undefined
      : failedConclusions.get(suite.conclusion);
  return conclusion === undefined || suite.workflowRun === null
    ? null
    : { ...suite.workflowRun, conclusion };
});

/** A check suite on a default branch head: the run that failed, or the name of the workflow that passed. */
export const githubBranchSuiteSchema = githubSuiteSchema.transform((suite) => ({
  failed: githubFailedSuiteSchema.parse(suite),
  passedWorkflow:
    suite.conclusion === 'SUCCESS'
      ? (suite.workflowRun?.workflow.name ?? null)
      : null,
}));
