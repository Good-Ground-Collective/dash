import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The GitHub feed events on Mission Control's `/events`. */
export class GithubFeedLiveEvents {
  /** A read just stored a connection's GitHub records for the signed-in person. */
  static readonly SYNCED: LiveEventDefinition<{ connectionId: string }> = {
    name: 'github.feed.synced',
    schema: z.object({ connectionId: z.string().min(1) }),
  };

  /** The person snoozed or unsnoozed a review request, perhaps on another device. */
  static readonly SNOOZED: LiveEventDefinition<{
    pullRequestId: string;
    snoozedUntil: string | null;
  }> = {
    name: 'github.review-request.snoozed',
    schema: z.object({
      pullRequestId: z.string().min(1),
      snoozedUntil: z.string().nullable(),
    }),
  };

  /** A review was posted on a pull request from Dash, perhaps in another tab. */
  static readonly REVIEWED: LiveEventDefinition<{
    pullRequestId: string;
    event: string;
  }> = {
    name: 'github.pull-request.reviewed',
    schema: z.object({
      pullRequestId: z.string().min(1),
      event: z.string().min(1),
    }),
  };
}
