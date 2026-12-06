import type { ArtifactRecord } from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactVersionInput } from '#src/artifacts/repositories/artifacts/artifacts.ts';

/** How recording a version changes its artifact, as the Postgres repository does. */
export class ArtifactMoves {
  /** The artifact once `props` is recorded: new, moved to a higher version, or as it was for an older one. */
  static of(
    props: ArtifactVersionInput,
    existing: ArtifactRecord | undefined,
    now: Date,
  ): ArtifactRecord {
    if (existing === undefined) {
      return {
        id: props.artifactId,
        principalId: props.principalId,
        sessionId: props.sessionId,
        agentId: props.agentId,
        questionId: props.questionId,
        title: props.title,
        kind: props.kind,
        links: props.links,
        latestVersion: props.version,
        createdAt: now,
        updatedAt: now,
      };
    }
    if (props.version <= existing.latestVersion) {
      return existing;
    }
    return {
      ...existing,
      title: props.title,
      kind: props.kind,
      links: props.links,
      latestVersion: props.version,
      questionId: props.questionId ?? existing.questionId,
      updatedAt: now,
    };
  }
}
