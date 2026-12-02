import {
  GuestTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { MentionCredentialsUnreadableError } from '#src/mentions/errors.ts';

const statusSchema = z.object({ status: z.int() });

/** What Dash tells a person about a read of their connection that failed. */
export class MentionSyncFailures {
  /** Only Dash's own wording passes through; a provider's error could carry request details. */
  static describe(props: {
    error: Error;
    provider: 'github' | 'jira';
  }): string {
    const { error } = props;
    const provider = props.provider === 'github' ? 'GitHub' : 'Jira';
    if (error instanceof MentionCredentialsUnreadableError) {
      return `Dash can’t read this ${provider} connection’s stored token any more; add it again in Settings.`;
    }
    if (error instanceof TrackerRateLimitedError) {
      return `${provider}’s rate limit for this connection is used up; Dash reads again after ${error.resetAt.toISOString().slice(11, 16)} UTC.`;
    }
    if (error instanceof GuestTokenRejectedError) {
      return 'GitHub refused the stored token; add the organization again in Settings.';
    }
    const status = statusSchema.safeParse(error);
    if (
      status.success &&
      (status.data.status === 401 || status.data.status === 403)
    ) {
      return `${provider} refused the stored credentials; add the connection again in Settings.`;
    }
    return status.success
      ? `${provider} answered ${String(status.data.status)}. Dash tries again at the next sync.`
      : `Reading ${provider} failed. Dash tries again at the next sync.`;
  }
}
