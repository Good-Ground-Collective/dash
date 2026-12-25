import { DBOS, Error as DbosErrors } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { GithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import type { SyncOutcome } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';

const steppedGithubFeedAnnouncementPropsSchema = z.object({
  announcement: z.custom<GithubFeedAnnouncement>(),
});

/**
 * Announces from a workflow body, in a step, since it looks up who to tell. A failure is logged
 * and never thrown, so it cannot fail the read or hold up the follow-up; only cancellation of
 * the workflow is rethrown.
 */
export class SteppedGithubFeedAnnouncement implements GithubFeedAnnouncement {
  private readonly announcement: GithubFeedAnnouncement;

  constructor(props: z.input<typeof steppedGithubFeedAnnouncementPropsSchema>) {
    this.announcement =
      steppedGithubFeedAnnouncementPropsSchema.parse(props).announcement;
  }

  async announce(props: {
    connectionId: string;
    outcome: SyncOutcome;
  }): Promise<void> {
    try {
      await DBOS.runStep(() => this.announcement.announce(props), {
        name: 'githubFeedAnnouncement',
      });
    } catch (error) {
      if (
        error instanceof DbosErrors.DBOSWorkflowCancelledError ||
        error instanceof DbosErrors.DBOSAwaitedWorkflowCancelledError
      ) {
        throw error;
      }
      DBOS.logger.warn(
        `Announcing the read of GitHub connection ${props.connectionId} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
