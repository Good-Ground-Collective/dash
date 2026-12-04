import {
  activityFeedCapability,
  Capability,
  checkJobLogsCapability,
  connectFlowCapability,
  customFieldsCapability,
  followableProjectsCapability,
  guestPullRequestDetailsCapability,
  guestPullRequestDiffCapability,
  guestPullRequestReviewCapability,
  installationPermissionsCapability,
  pullRequestDetailsCapability,
  pullRequestDiffCapability,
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

  it.each<Capability<object>>([
    connectFlowCapability,
    activityFeedCapability,
    taskTrackerCapability,
    checkJobLogsCapability,
    pullRequestDetailsCapability,
    pullRequestDiffCapability,
    followableProjectsCapability,
    installationPermissionsCapability,
    pullRequestReviewCapability,
  ])('offers $name only when the App is configured', (capability) => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(integration.capability(capability)).toBeUndefined();
    expect(withApp.capability(capability)).toBeDefined();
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

describe('GithubIntegration guest capabilities', () => {
  const integration = new GithubIntegration({ id: 'github-acme' });

  it('offers guest pull request details with or without the App', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(
      integration.capability(guestPullRequestDetailsCapability),
    ).toBeDefined();
    expect(withApp.capability(guestPullRequestDetailsCapability)).toBeDefined();
  });

  it('offers guest pull request diffs with or without the App', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(
      integration.capability(guestPullRequestDiffCapability),
    ).toBeDefined();
    expect(withApp.capability(guestPullRequestDiffCapability)).toBeDefined();
  });

  it('offers guest pull request reviews with or without the App', () => {
    const withApp = new GithubIntegration({ id: 'github', app: appConfig });

    expect(
      integration.capability(guestPullRequestReviewCapability),
    ).toBeDefined();
    expect(withApp.capability(guestPullRequestReviewCapability)).toBeDefined();
  });
});
