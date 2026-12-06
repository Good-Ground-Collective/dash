import type { LiveEvent } from '#src/live/contracts/live-event.ts';

/** The live events about an artifact's comments. */
export class ArtifactCommentEvents {
  /** Tells the artifact's owner that its comments changed, so a view of them reloads the list. */
  static changed(props: { userId: string; artifactId: string }): LiveEvent {
    return {
      type: 'artifact.comments-changed',
      audience: { kind: 'person', userId: props.userId },
      data: { artifactId: props.artifactId },
    };
  }
}
