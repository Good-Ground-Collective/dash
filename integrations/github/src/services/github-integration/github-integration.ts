import {
  activityFeedCapability,
  type Capabilities,
  type Capability,
  CapabilitySet,
  checkJobLogsCapability,
  connectFlowCapability,
  customFieldsCapability,
  followableProjectsCapability,
  guestActivityFeedCapability,
  guestMentionsCapability,
  guestPullRequestReviewCapability,
  guestPullRequestDetailsCapability,
  guestPullRequestDiffCapability,
  guestTokenCapability,
  installationPermissionsCapability,
  type Integration,
  projectsTokenCapability,
  pullRequestDetailsCapability,
  pullRequestDiffCapability,
  pullRequestReviewCapability,
  sourceControlCapability,
  taskTrackerCapability,
  webhookMentionsCapability,
} from '@dash/integrations-core';
import { request as octokitRequest } from '@octokit/request';
import { z } from 'zod';

import type { GithubAppConfig } from '#src/contracts/github-app-config.ts';
import { GithubActivityFeed } from '#src/services/github-activity-feed/github-activity-feed.ts';
import { GithubCheckJobLogs } from '#src/services/github-check-job-logs/github-check-job-logs.ts';
import { GithubConnectFlow } from '#src/services/github-connect-flow/github-connect-flow.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestActivityFeed } from '#src/services/github-guest/github-guest-activity-feed.ts';
import { GithubGuestGraphql } from '#src/services/github-guest/github-guest-graphql.ts';
import { GithubGuestMentionReader } from '#src/services/github-guest/github-guest-mention-reader.ts';
import { GithubGuestPullDetails } from '#src/services/github-guest/github-guest-pull-details.ts';
import {
  GithubGuestPullDiff,
  guestPullDiffRememberedAnswers,
} from '#src/services/github-guest/github-guest-pull-diff.ts';
import { GithubGuestReviewWriter } from '#src/services/github-guest/github-guest-review-writer.ts';
import { GithubGuestTokenInspector } from '#src/services/github-guest/github-guest-token-inspector.ts';
import { OctokitGithubGuestTransport } from '#src/services/github-guest/github-guest-transport.ts';
import { GithubWebhookMentionReader } from '#src/services/github-mentions/github-webhook-mention-reader.ts';
import { GithubFollowableProjects } from '#src/services/github-followable-projects/github-followable-projects.ts';
import { GithubInstallationPermissions } from '#src/services/github-installation-permissions/github-installation-permissions.ts';
import { GithubInstallations } from '#src/services/github-installations/github-installations.ts';
import { GithubPullDetails } from '#src/services/github-pull-details/github-pull-details.ts';
import { GithubPullDiff } from '#src/services/github-pull-diff/github-pull-diff.ts';
import { GithubPullReview } from '#src/services/github-pull-review/github-pull-review.ts';
import { GithubProjectsTokenInspector } from '#src/services/github-projects-token/github-projects-token-inspector.ts';
import { GithubProjectFields } from '#src/services/github-project-fields/github-project-fields.ts';
import { GithubSourceControl } from '#src/services/github-source-control/github-source-control.ts';
import { GithubTaskTracker } from '#src/services/github-task-tracker/github-task-tracker.ts';

export const githubIntegrationPropsSchema = z.object({
  id: z.string().min(1),
});

/**
 * One GitHub connection. Offers source control and the guest token check, activity feed, mentions,
 * pull request details, pull request diffs and pull request reviews, which need no App; and the
 * App's connect flow, activity feed, webhook mentions, task tracking, the list of Projects to
 * follow, Project custom fields, check job logs, pull request details, pull request diffs, posting
 * pull request reviews as the person and the App's permissions in an installation when the App is
 * configured.
 */
export class GithubIntegration implements Integration {
  readonly id: string;
  readonly provider = 'github';
  private readonly capabilities: Capabilities;

  constructor(
    props: z.input<typeof githubIntegrationPropsSchema> & {
      /** The registered App. Without it, the connect flow isn't offered. */
      app?: GithubAppConfig | undefined;
    },
  ) {
    this.id = githubIntegrationPropsSchema.parse(props).id;
    const request = octokitRequest.defaults({
      headers: { 'user-agent': 'dash-mission-control' },
    });
    const guestTransport = new OctokitGithubGuestTransport({ request });
    const guestReads = new EtagGithubConditionalReads({
      transport: guestTransport,
    });
    const capabilities = CapabilitySet.empty()
      .with(sourceControlCapability, new GithubSourceControl())
      .with(
        guestTokenCapability,
        new GithubGuestTokenInspector({ transport: guestTransport }),
      )
      .with(
        guestActivityFeedCapability,
        new GithubGuestActivityFeed({ reads: guestReads }),
      )
      .with(
        guestMentionsCapability,
        new GithubGuestMentionReader({ reads: guestReads }),
      )
      .with(
        guestPullRequestDetailsCapability,
        new GithubGuestPullDetails({
          reads: guestReads,
          graphql: new GithubGuestGraphql({ request }),
        }),
      )
      .with(
        guestPullRequestDiffCapability,
        new GithubGuestPullDiff({
          reads: new EtagGithubConditionalReads({
            transport: guestTransport,
            maxEntries: guestPullDiffRememberedAnswers,
          }),
        }),
      )
      .with(
        guestPullRequestReviewCapability,
        new GithubGuestReviewWriter({ transport: guestTransport }),
      );
    if (props.app === undefined) {
      this.capabilities = capabilities;
      return;
    }
    this.capabilities = GithubIntegration.withApp({
      capabilities,
      app: props.app,
      request,
    });
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }

  private static withApp(props: {
    capabilities: Capabilities;
    app: GithubAppConfig;
    request: typeof octokitRequest;
  }): Capabilities {
    const { capabilities, app, request } = props;
    const installation = {
      appId: app.appId,
      privateKey: app.privateKey,
      request,
    };
    return capabilities
      .with(connectFlowCapability, new GithubConnectFlow({ config: app }))
      .with(activityFeedCapability, new GithubActivityFeed(installation))
      .with(taskTrackerCapability, new GithubTaskTracker(installation))
      .with(
        followableProjectsCapability,
        new GithubFollowableProjects(installation),
      )
      .with(
        projectsTokenCapability,
        new GithubProjectsTokenInspector({ request: installation.request }),
      )
      .with(customFieldsCapability, new GithubProjectFields(installation))
      .with(checkJobLogsCapability, new GithubCheckJobLogs(installation))
      .with(pullRequestDetailsCapability, new GithubPullDetails(installation))
      .with(pullRequestDiffCapability, new GithubPullDiff(installation))
      .with(pullRequestReviewCapability, new GithubPullReview({ request }))
      .with(
        installationPermissionsCapability,
        new GithubInstallationPermissions({
          installations: new GithubInstallations({
            ...installation,
            slug: app.slug,
          }),
        }),
      )
      .with(webhookMentionsCapability, new GithubWebhookMentionReader());
  }
}
