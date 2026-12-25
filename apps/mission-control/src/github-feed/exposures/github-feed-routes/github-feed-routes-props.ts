import type { IntegrationRegistry } from '@dash/integrations-core';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { CheckJobRepository } from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import type { GithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import type {
  PullDetailsRepository,
  ReviewTargetRepository,
} from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { PullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';
import type { ReviewBotRepository } from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';
import type { ReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import type { PullReviewStateReader } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import type { GithubReconcileWorkflows } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/** What the module holds that its routes are built from. */
export interface GithubFeedRoutesProps {
  registry: IntegrationRegistry;
  identity: Pick<Identity, 'session'>;
  workspaces: Pick<WorkspaceRepository, 'membership'>;
  authorization: WorkspaceAuthorization;
  linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
  reader: GithubRecordReader;
  checkJobs: CheckJobRepository;
  targets: PullDetailsRepository & ReviewTargetRepository;
  watchedChecks: WatchedChecksRepository;
  reviewSnoozes: ReviewSnoozeRepository;
  connectionWorkspaces: GithubConnectionWorkspaces;
  reviewBots: ReviewBotRepository;
  ticketLinkRules: TicketLinkRuleRepository;
  liveEvents: LiveEvents;
  reviewBotLogin: string;
  pullReviewSubmissions: PullReviewSubmissionRepository;
  guestTokens: Pick<
    GithubGuestVault,
    'open' | 'reviewAccess' | 'recordReviewAccess'
  > | null;
  ownedGithub: () =>
    Pick<OwnedConnections, 'userGrant' | 'writeAsPerson'> | undefined;
  workflows: GithubReconcileWorkflows;
  reviewStates: PullReviewStateReader;
}
