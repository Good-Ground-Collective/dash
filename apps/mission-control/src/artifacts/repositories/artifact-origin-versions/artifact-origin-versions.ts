import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { ArtifactOriginVersionRecord } from '#src/artifacts/contracts/artifact-origin-version.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleArtifactOriginVersionsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A system reader for the artifact origin, which reads across workspaces because the origin serves content by unguessable version id. */
export interface ArtifactOriginVersions {
  /** The version with this id when it is accepted, with the principal that owns its artifact and the kind that version was reported with, which an older version keeps when a newer one changes the artifact's kind, or null. A pending or rejected version is not served. */
  findAccepted(props: {
    versionId: string;
  }): Promise<ArtifactOriginVersionRecord | null>;
}

export class DrizzleArtifactOriginVersions implements ArtifactOriginVersions {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactOriginVersionsPropsSchema>) {
    this.database =
      drizzleArtifactOriginVersionsPropsSchema.parse(props).database;
  }

  async findAccepted(props: {
    versionId: string;
  }): Promise<ArtifactOriginVersionRecord | null> {
    const [row] = await this.database.system
      .select({
        versionId: artifactVersionTable.id,
        variants: artifactVersionTable.variants,
        principalId: artifactTable.serviceProfileId,
        kind: artifactVersionTable.kind,
      })
      .from(artifactVersionTable)
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactVersionTable.artifactId),
      )
      .where(
        and(
          eq(artifactVersionTable.id, props.versionId),
          eq(artifactVersionTable.status, 'accepted'),
        ),
      );
    return row ?? null;
  }
}
