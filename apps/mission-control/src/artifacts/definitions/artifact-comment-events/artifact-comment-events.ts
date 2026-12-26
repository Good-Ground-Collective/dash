import type { LiveEvent } from '#src/live/contracts/live-event.ts';

/** The live events about an artifact's comments. */
export class ArtifactCommentEvents {
  /** Tells the artifact's workspace that its comments changed, so a view of them reloads the list. */
  static changed(props: {
    workspaceId: string;
    artifactId: string;
  }): LiveEvent {
    return {
      type: 'artifact.comments-changed',
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: { artifactId: props.artifactId },
    };
  }
}
