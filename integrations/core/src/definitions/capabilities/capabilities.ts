import type { ActivityFeed } from '#src/contracts/activity-feed.ts';
import type { CheckJobLogs } from '#src/contracts/check-job/check-job-logs.ts';
import type { ConnectFlow } from '#src/contracts/connect-flow.ts';
import type {
  CustomFieldReader,
  SiteFieldReader,
} from '#src/contracts/custom-fields.ts';
import type { FollowableProjects } from '#src/contracts/followable-projects/followable-projects.ts';
import type { FollowableWorkSearch } from '#src/contracts/followable-work/followable-work.ts';
import type { FollowedWorkTracker } from '#src/contracts/followed-work/followed-work-tracker.ts';
import type { GuestActivityFeed } from '#src/contracts/guest-activity-feed/guest-activity-feed.ts';
import type { GuestTokenInspector } from '#src/contracts/guest-token/guest-token.ts';
import type { InstallationPermissionsReader } from '#src/contracts/installation-permissions/installation-permissions.ts';
import type { GuestMentionReader } from '#src/contracts/mentions/guest-mentions.ts';
import type { SiteMentionReader } from '#src/contracts/mentions/site-mentions.ts';
import type { WebhookMentionReader } from '#src/contracts/mentions/webhook-mentions.ts';
import type { ProjectsTokenInspector } from '#src/contracts/projects-token/projects-token.ts';
import type {
  GuestPullRequestDetailsReader,
  PullRequestDetailsReader,
} from '#src/contracts/pull-request-details/pull-request-details.ts';
import type {
  GuestPullRequestDiffReader,
  PullRequestDiffReader,
} from '#src/contracts/pull-request-diff/pull-request-diff.ts';
import type {
  GuestPullRequestReviewWriter,
  PullRequestReviewWriter,
} from '#src/contracts/pull-request-review/pull-request-review.ts';
import type { ServiceAccountSignIn } from '#src/contracts/service-account/service-account-sign-in.ts';
import type { SiteCredentialInspector } from '#src/contracts/site-credential/site-credential.ts';
import type { SitePermissionReader } from '#src/contracts/site-permissions/site-permissions.ts';
import type { SiteWebhookAdministration } from '#src/contracts/site-webhooks/site-webhook-admin.ts';
import type { SiteWebhooks } from '#src/contracts/site-webhooks/site-webhooks.ts';
import type { SourceControl } from '#src/contracts/source-control.ts';
import type { TaskTracker } from '#src/contracts/task-tracker.ts';
import { Capability } from '#src/definitions/capabilities/capability.ts';

/** Initiatives, epics and tickets through an installation of the provider's app, for `owned` connections. */
export const taskTrackerCapability = new Capability<TaskTracker>({
  name: 'task-tracker',
});

export const sourceControlCapability = new Capability<SourceControl>({
  name: 'source-control',
});

/**
 * The mappable fields of Projects, read through an installation of the provider's app, for `owned`
 * connections.
 */
export const customFieldsCapability = new Capability<CustomFieldReader>({
  name: 'custom-fields',
});

/**
 * The mappable fields of a site, read with a login for it, for `guest` connections.
 */
export const siteFieldsCapability = new Capability<SiteFieldReader>({
  name: 'site-fields',
});

/** Installing and authorizing a provider's app, for `owned` connections. */
export const connectFlowCapability = new Capability<ConnectFlow>({
  name: 'connect-flow',
});

/** A person's open work through an installation of the provider's app, for `owned` connections. */
export const activityFeedCapability = new Capability<ActivityFeed>({
  name: 'activity-feed',
});

/** One pipeline job and the end of its failing step's log, read on demand through an installation of the provider's app, for `owned` connections. */
export const checkJobLogsCapability = new Capability<CheckJobLogs>({
  name: 'check-job-logs',
});

/** One pull request's conversation, reviewers and linked issues, read on demand through an installation of the provider's app, for `owned` connections. */
export const pullRequestDetailsCapability =
  new Capability<PullRequestDetailsReader>({ name: 'pull-request-details' });

/** One pull request's conversation, reviewers and linked issues, read on demand with a token a person gave, for `guest` connections. */
export const guestPullRequestDetailsCapability =
  new Capability<GuestPullRequestDetailsReader>({
    name: 'guest-pull-request-details',
  });

/** One pull request's changed files as hunks, read on demand through an installation of the provider's app, for `owned` connections. */
export const pullRequestDiffCapability = new Capability<PullRequestDiffReader>({
  name: 'pull-request-diff',
});

/** One pull request's changed files as hunks, read on demand with a token a person gave, for `guest` connections. */
export const guestPullRequestDiffCapability =
  new Capability<GuestPullRequestDiffReader>({
    name: 'guest-pull-request-diff',
  });

/** Checking a person's own token for reading the Projects their personal account owns, for `owned` connections. */
export const projectsTokenCapability = new Capability<ProjectsTokenInspector>({
  name: 'projects-token',
});

/** Checking a login for one of the provider's sites, for `guest` connections. */
export const siteCredentialCapability = new Capability<SiteCredentialInspector>(
  { name: 'site-credential' },
);

/** Signing in to one of the provider's sites as a service account, with no person involved. */
export const serviceAccountSignInCapability =
  new Capability<ServiceAccountSignIn>({ name: 'service-account-sign-in' });

/** Reading which of the permissions Dash needs a login lacks on one of the provider's sites. */
export const sitePermissionsCapability = new Capability<SitePermissionReader>({
  name: 'site-permissions',
});

/** Verifying the deliveries of a webhook registered on one of the provider's sites. */
export const siteWebhooksCapability = new Capability<SiteWebhooks>({
  name: 'site-webhooks',
});

/** Registering and rotating a webhook on one of the provider's sites, as an administrator of it. */
export const siteWebhookAdministrationCapability =
  new Capability<SiteWebhookAdministration>({
    name: 'site-webhook-administration',
  });

/** Listing the Projects an installation of the provider's app can read, for a person to follow, for `owned` connections. */
export const followableProjectsCapability = new Capability<FollowableProjects>({
  name: 'followable-projects',
});

/** Searching a site's ideas and epics for a person to follow, for `guest` connections. */
export const followableWorkCapability = new Capability<FollowableWorkSearch>({
  name: 'followable-work',
});

/** Initiatives, epics and tickets a person follows on one of the provider's sites, read with a login for it, for `guest` connections. */
export const followedWorkTrackerCapability =
  new Capability<FollowedWorkTracker>({ name: 'followed-work-tracker' });

/** Checking a person's own token for reading one organization as a guest, for `guest` connections. */
export const guestTokenCapability = new Capability<GuestTokenInspector>({
  name: 'guest-token',
});

/** A person's open work in one organization, read with a token they gave, for `guest` connections. */
export const guestActivityFeedCapability = new Capability<GuestActivityFeed>({
  name: 'guest-activity-feed',
});

/** The text in one organization that names a person, read with a token they gave, for `guest` connections. */
export const guestMentionsCapability = new Capability<GuestMentionReader>({
  name: 'guest-mentions',
});

/** The comments on a site's recently updated issues that name a person, read with a login for the site, for `guest` connections. */
export const siteMentionsCapability = new Capability<SiteMentionReader>({
  name: 'site-mentions',
});

/** The text a webhook delivery carries that names anyone, for `owned` connections. */
export const webhookMentionsCapability = new Capability<WebhookMentionReader>({
  name: 'webhook-mentions',
});

/** Posting a pull request review with a person's app user token, for `owned` connections. */
export const pullRequestReviewCapability =
  new Capability<PullRequestReviewWriter>({ name: 'pull-request-review' });

/** Posting a pull request review with the token a person gave, for `guest` connections. */
export const guestPullRequestReviewCapability =
  new Capability<GuestPullRequestReviewWriter>({
    name: 'guest-pull-request-review',
  });

/** What the provider's app may do in an installation, read as the app, for `owned` connections. */
export const installationPermissionsCapability =
  new Capability<InstallationPermissionsReader>({
    name: 'installation-permissions',
  });
