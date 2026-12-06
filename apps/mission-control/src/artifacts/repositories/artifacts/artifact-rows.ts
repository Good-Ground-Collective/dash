import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';

/** Turns database rows into the records the rest of Mission Control reads. */
export class ArtifactRows {
  static artifact(row: typeof artifactTable.$inferSelect): ArtifactRecord {
    return {
      id: row.id,
      principalId: row.serviceProfileId,
      sessionId: row.sessionId,
      agentId: row.agentId,
      questionId: row.questionId,
      title: row.title,
      kind: row.kind,
      links: row.links,
      latestVersion: row.latestVersion,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  static version(
    row: typeof artifactVersionTable.$inferSelect,
  ): ArtifactVersionRecord {
    return {
      id: row.id,
      artifactId: row.artifactId,
      version: row.version,
      title: row.title,
      kind: row.kind,
      widths: row.widths,
      variants: row.variants,
      addresses: row.addresses,
      status: row.status,
      problems: row.problems,
      createdAt: row.createdAt,
    };
  }
}
