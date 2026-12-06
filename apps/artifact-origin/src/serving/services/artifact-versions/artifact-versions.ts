import type { ArtifactVersionMetadata } from '#src/serving/contracts/artifact-version-metadata.ts';

/** Which versions may be served, and what each holds. */
export interface ArtifactVersions {
  /** The accepted version with this id, or null when there is none. Throws `ArtifactUnavailableError` when that cannot be told. */
  find(props: { versionId: string }): Promise<ArtifactVersionMetadata | null>;
}
