import type { ArtifactOriginVersionRecord } from '#src/artifacts/contracts/artifact-origin-version.ts';
import type { ArtifactOriginVersions } from '#src/artifacts/repositories/artifact-origin-versions/artifact-origin-versions.ts';

/** Accepted versions held in memory, for the routes that answer the artifact origin. */
export class InMemoryArtifactOriginVersions implements ArtifactOriginVersions {
  private readonly accepted = new Map<string, ArtifactOriginVersionRecord>();

  /** Makes `record` an accepted version. */
  accept(record: ArtifactOriginVersionRecord): void {
    this.accepted.set(record.versionId, record);
  }

  async findAccepted(props: {
    versionId: string;
  }): Promise<ArtifactOriginVersionRecord | null> {
    return this.accepted.get(props.versionId) ?? null;
  }
}
