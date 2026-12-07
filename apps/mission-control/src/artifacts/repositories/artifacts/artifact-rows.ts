import type {
  ArtifactRecord,
  ArtifactStatusRecord,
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
      links: row.links,
      widths: row.widths,
      variants: row.variants,
      addresses: row.addresses,
      status: row.status,
      problems: row.problems,
      verdictDeliveredAt: row.verdictDeliveredAt,
      createdAt: row.createdAt,
    };
  }

  /** The verdict a settled version's row holds, with the session of its artifact. */
  static status(props: {
    version: typeof artifactVersionTable.$inferSelect;
    sessionId: string;
  }): ArtifactStatusRecord {
    const { version } = props;
    return {
      versionId: version.id,
      artifactId: version.artifactId,
      sessionId: props.sessionId,
      version: version.version,
      state: version.status === 'accepted' ? 'accepted' : 'rejected',
      problems: version.problems ?? [],
      reportedAt: version.createdAt,
    };
  }
}
