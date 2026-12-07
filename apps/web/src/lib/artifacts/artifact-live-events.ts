import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

const commentsChangedSchema = z.object({
  artifactId: z.uuid(),
});

/** The artifact events on Mission Control's `/events`. */
export class ArtifactLiveEvents {
  /** An artifact's comments changed, for the person who owns it. The event names the artifact and leaves the comments to be read. */
  static readonly COMMENTS_CHANGED: LiveEventDefinition<
    z.infer<typeof commentsChangedSchema>
  > = {
    name: 'artifact.comments-changed',
    schema: commentsChangedSchema,
  };
}
