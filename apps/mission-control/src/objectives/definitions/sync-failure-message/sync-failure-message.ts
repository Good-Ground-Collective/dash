import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { RateLimitPauseMessage } from '#src/objectives/definitions/rate-limit-pause-message/rate-limit-pause-message.ts';
import { ReadFailureMessage } from '#src/objectives/definitions/read-failure-message/read-failure-message.ts';
import {
  ObjectiveConnectionUnreadableError,
  ObjectiveInstallationSuspendedError,
  ObjectiveJiraCredentialsUnreadableError,
  ObjectiveProjectsTokenUnreadableError,
} from '#src/objectives/errors.ts';

const statusSchema = z.object({ status: z.int() });

/** What a person is told about why a sync of a connection's objectives failed. */
export class SyncFailureMessage {
  /**
   * What home shows. Only Dash's own messages pass through; a provider's error could carry
   * request details. The wording of the token messages assumes the GitHub tracker, the only
   * one that raises them.
   */
  static of(props: { error: Error; provider: string }): string {
    const { error, provider } = props;
    if (error instanceof ObjectiveInstallationSuspendedError) {
      return error.message;
    }
    if (error instanceof ObjectiveConnectionUnreadableError) {
      return 'This connection can’t be read until it is reconnected.';
    }
    if (error instanceof TrackerAccountUnsupportedError) {
      return 'GitHub doesn’t let apps read a personal account’s Projects. Add a Projects token in Settings › GitHub to read them.';
    }
    if (error instanceof ProjectsTokenRejectedError) {
      return 'Your Projects token was rejected; add a new one in Settings › GitHub';
    }
    if (error instanceof ObjectiveProjectsTokenUnreadableError) {
      return 'Dash can’t read your stored Projects token any more; add a new one in Settings › GitHub';
    }
    if (error instanceof TrackerRateLimitedError) {
      return RateLimitPauseMessage.of(error);
    }
    if (error instanceof ObjectiveJiraCredentialsUnreadableError) {
      return 'Dash can’t read this Jira site’s stored token any more; add the site again in Settings.';
    }
    const status = statusSchema.safeParse(error);
    if (provider === 'jira') {
      return SyncFailureMessage.describeJira(
        status.success ? status.data.status : null,
      );
    }
    return status.success
      ? `The tracker answered ${status.data.status}. Dash tries again at the next sync.`
      : ReadFailureMessage.of({ provider });
  }

  /**
   * What home shows for a Jira site's failed read, given the status Jira answered with when
   * it answered.
   */
  private static describeJira(status: number | null): string {
    if (status === 401 || status === 403) {
      return 'Jira refused the stored credentials; add the site again in Settings.';
    }
    return status === null
      ? ReadFailureMessage.of({ provider: 'jira' })
      : `Jira answered ${String(status)}. Dash tries again at the next sync.`;
  }
}
