import {
  activityFeedCapability,
  Capability,
  checkJobLogsCapability,
  connectFlowCapability,
  customFieldsCapability,
  followableProjectsCapability,
  guestPullRequestDetailsCapability,
  pullRequestDetailsCapability,
  pullRequestReviewCapability,
  sourceControlCapability,
  taskTrackerCapability,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { appConfig } from '#src/__tests__/support/fake-github.ts';
import { GithubIntegration } from '#src/services/github-integration/github-integration.ts';

describe('GithubIntegration', () => {
  const integration = new GithubIntegration({ id: 'github-acme' });

  it('identifies as the github provider under its own id', () => {
    expect(integration).toMatchObject({
      id: 'github-acme',
      provider: 'github',
    });
  });

  it('rejects an empty id', () => {
    expect(() => new GithubIntegration({ id: '' })).toThrow(ZodError);
  });

  it('offers source control and custom fields', () => {
    expect(integration.capability(sourceControlCapability)).toBeDefined();
    expect(integration.capability(customFieldsCapability)).toBeDefined();
  });

  it('offers the connect flow, activity feed, task tracking and check job logs only when the App is configured', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(integration.capability(connectFlowCapability)).toBeUndefined();
    expect(integration.capability(activityFeedCapability)).toBeUndefined();
    expect(integration.capability(taskTrackerCapability)).toBeUndefined();
    expect(integration.capability(checkJobLogsCapability)).toBeUndefined();
    expect(withApp.capability(connectFlowCapability)).toBeDefined();
    expect(withApp.capability(activityFeedCapability)).toBeDefined();
    expect(withApp.capability(taskTrackerCapability)).toBeDefined();
    expect(withApp.capability(checkJobLogsCapability)).toBeDefined();
    expect(
      integration.capability(pullRequestDetailsCapability),
    ).toBeUndefined();
    expect(withApp.capability(pullRequestDetailsCapability)).toBeDefined();
    expect(
      integration.capability(followableProjectsCapability),
    ).toBeUndefined();
    expect(withApp.capability(followableProjectsCapability)).toBeDefined();
  });

  it('offers posting pull request reviews only when the App is configured', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(integration.capability(pullRequestReviewCapability)).toBeUndefined();
    expect(withApp.capability(pullRequestReviewCapability)).toBeDefined();
  });

  it('offers guest pull request details with or without the App', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(
      integration.capability(guestPullRequestDetailsCapability),
    ).toBeDefined();
    expect(withApp.capability(guestPullRequestDetailsCapability)).toBeDefined();
  });

  it('offers nothing else', () => {
    const unknown = new Capability<object>({ name: 'unknown' });
    expect(integration.capability(unknown)).toBeUndefined();
  });

  it('reads nothing while source control is a stub', async () => {
    await expect(
      integration
        .capability(sourceControlCapability)
        ?.getCheckRollup({ pullRequestId: 'PR_1' }),
    ).resolves.toBeNull();
  });
});
