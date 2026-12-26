import type { LiveEvent } from '#src/live/contracts/live-event.ts';

/** The live events about an artifact's versions. */
export class ArtifactVersionEvents {
  /** Tells the artifact's workspace that a version of it was accepted, which is when its members can see it. */
  static accepted(props: {
    workspaceId: string;
    artifactId: string;
  }): LiveEvent {
    return {
      type: 'artifact.version-accepted',
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: { artifactId: props.artifactId },
    };
  }
}
