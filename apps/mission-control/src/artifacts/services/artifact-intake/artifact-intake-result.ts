import type { ArtifactVersionStatus } from '#src/artifacts/definitions/artifact-version-statuses/artifact-version-statuses.ts';

/** What taking in an `agent.artifact` did: kept the version and settled it, found it already kept, or found its ids held by something else. */
export type ArtifactIntakeResult =
  | {
      kind: 'recorded' | 'duplicate';
      artifactId: string;
      version: number;
      status: ArtifactVersionStatus;
    }
  | { kind: 'id-in-use'; message: string };
