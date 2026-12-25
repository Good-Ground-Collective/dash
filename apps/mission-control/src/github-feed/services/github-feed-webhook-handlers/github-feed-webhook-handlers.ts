import type { WebhookEventHandler } from '#src/connections/contracts/webhook-events.ts';
import { githubFeedEvents } from '#src/github-feed/definitions/feed-events/feed-events.ts';
import { AcceptedPermissionsHandler } from '#src/github-feed/services/accepted-permissions-handler/accepted-permissions-handler.ts';
import { GithubFeedEventHandler } from '#src/github-feed/services/github-feed-event-handler/github-feed-event-handler.ts';
import type { ConnectionReads } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import type { GithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import type { InstallationPermissionsCache } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';

/** Everything the GitHub feed does when GitHub's webhooks report something. */
export class GithubFeedWebhookHandlers {
  static for(props: {
    syncRequests: Pick<GithubSyncRequests, 'request'>;
    workflows: ConnectionReads;
    permissions: InstallationPermissionsCache;
  }): WebhookEventHandler[] {
    const { syncRequests, workflows, permissions } = props;
    return [
      ...githubFeedEvents.map(
        ({ event, actions }) =>
          new GithubFeedEventHandler({
            event,
            actions,
            syncRequests,
            workflows,
          }),
      ),
      new AcceptedPermissionsHandler({ permissions }),
    ];
  }
}
