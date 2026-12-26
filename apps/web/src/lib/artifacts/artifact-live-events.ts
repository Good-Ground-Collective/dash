import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

const commentsChangedSchema = z.object({
  artifactId: z.uuid(),
});

const versionAcceptedSchema = z.object({
  artifactId: z.uuid(),
});

/** The artifact events on Mission Control's `/events`. */
export class ArtifactLiveEvents {
  /** An artifact's comments changed, told to everyone acting in its workspace. The event names the artifact and leaves the comments to be read. */
  static readonly COMMENTS_CHANGED: LiveEventDefinition<
    z.infer<typeof commentsChangedSchema>
  > = {
    name: 'artifact.comments-changed',
    schema: commentsChangedSchema,
  };

  /** A version of an artifact was accepted, which is when the workspace's pages can show it. */
  static readonly VERSION_ACCEPTED: LiveEventDefinition<
    z.infer<typeof versionAcceptedSchema>
  > = {
    name: 'artifact.version-accepted',
    schema: versionAcceptedSchema,
  };

  /** The accepted version event for one artifact. `artifactId` is asked when an event arrives, so it follows the artifact the page shows now, and answers `null` while it shows none. */
  static versionAcceptedFor(
    artifactId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof versionAcceptedSchema>> {
    return {
      name: ArtifactLiveEvents.VERSION_ACCEPTED.name,
      schema: versionAcceptedSchema.refine(
        (accepted) => accepted.artifactId === artifactId(),
      ),
    };
  }
}
