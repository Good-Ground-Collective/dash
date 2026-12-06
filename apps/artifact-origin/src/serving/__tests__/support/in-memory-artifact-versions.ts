import type { ArtifactVersionMetadata } from '#src/serving/contracts/artifact-version-metadata.ts';
import type { ArtifactVersions } from '#src/serving/services/artifact-versions/artifact-versions.ts';

/** Accepted versions held in memory. */
export class InMemoryArtifactVersions implements ArtifactVersions {
  private readonly known = new Map<string, ArtifactVersionMetadata>();

  add(metadata: ArtifactVersionMetadata): void {
    this.known.set(metadata.versionId, metadata);
  }

  async find(props: {
    versionId: string;
  }): Promise<ArtifactVersionMetadata | null> {
    return this.known.get(props.versionId) ?? null;
  }
}
