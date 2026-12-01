import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The GitHub feed event on Mission Control's `/events`: a read just stored a connection's GitHub records for the signed-in person. */
export class GithubFeedLiveEvents {
  static readonly SYNCED: LiveEventDefinition<{ connectionId: string }> = {
    name: 'github.feed.synced',
    schema: z.object({ connectionId: z.string().min(1) }),
  };
}
