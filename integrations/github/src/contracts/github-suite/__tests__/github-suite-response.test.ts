import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { githubBranchSuiteSchema } from '#src/contracts/github-suite/github-suite-response.ts';

const { failedSuite } = ActivityNodes;

describe('githubBranchSuiteSchema', () => {
  it('reads a failed run as a run and no passed workflow', () => {
    const suite = githubBranchSuiteSchema.parse(
      failedSuite({ id: 'WFR_1', name: 'Deploy to staging' }),
    );

    expect(suite.passedWorkflow).toBeNull();
    expect(suite.failed).toMatchObject({
      conclusion: 'failure',
      workflow: { name: 'Deploy to staging' },
    });
  });

  it('reads a successful run as the workflow that passed', () => {
    const suite = githubBranchSuiteSchema.parse(
      failedSuite({ id: 'WFR_2', name: 'Release', conclusion: 'SUCCESS' }),
    );

    expect(suite).toEqual({ failed: null, passedWorkflow: 'Release' });
  });

  it('reads a cancelled run as neither', () => {
    const suite = githubBranchSuiteSchema.parse(
      failedSuite({ id: 'WFR_3', name: 'Lint', conclusion: 'CANCELLED' }),
    );

    expect(suite).toEqual({ failed: null, passedWorkflow: null });
  });
});
