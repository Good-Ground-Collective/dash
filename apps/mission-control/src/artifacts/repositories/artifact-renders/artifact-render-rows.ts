import type { ArtifactRenderRecord } from '#src/artifacts/contracts/artifact-records.ts';
import type { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';

/** Turns database rows into the render records the rest of Mission Control reads. */
export class ArtifactRenderRows {
  static record(
    row: typeof artifactRenderTable.$inferSelect,
  ): ArtifactRenderRecord {
    return {
      id: row.id,
      versionId: row.versionId,
      variantKey: row.variantKey,
      width: row.width,
      status: row.status,
      overflowPx: row.overflowPx,
      failure: row.failure,
      thumbnailSha256: row.thumbnailSha256,
      attempts: row.attempts,
      claimId: row.claimId,
    };
  }
}
