import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type {
  ArtifactMediaType,
  ArtifactObjectRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactObjectTable } from '#src/artifacts/repositories/artifact-objects/artifact-objects-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleArtifactObjectsPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface ArtifactObjects {
  /** Whether the principal's content with this hash is already stored. */
  has(props: { principalId: string; sha256: string }): Promise<boolean>;
  /** The record of the principal's content with this hash, or `null` when none is stored. */
  find(props: {
    principalId: string;
    sha256: string;
  }): Promise<ArtifactObjectRecord | null>;
  /** Records that the principal's content with this hash is stored, and answers the record. Recording it again changes nothing and answers the first record. */
  record(props: {
    principalId: string;
    sha256: string;
    bytes: number;
    mediaType: ArtifactMediaType;
  }): Promise<ArtifactObjectRecord>;
}

export class DrizzleArtifactObjects implements ArtifactObjects {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactObjectsPropsSchema>) {
    this.database = drizzleArtifactObjectsPropsSchema.parse(props).database;
  }

  async has(props: { principalId: string; sha256: string }): Promise<boolean> {
    const rows = await this.database.orm
      .select({ sha256: artifactObjectTable.sha256 })
      .from(artifactObjectTable)
      .where(
        and(
          eq(artifactObjectTable.serviceProfileId, props.principalId),
          eq(artifactObjectTable.sha256, props.sha256),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async find(props: {
    principalId: string;
    sha256: string;
  }): Promise<ArtifactObjectRecord | null> {
    const [row] = await this.database.orm
      .select()
      .from(artifactObjectTable)
      .where(
        and(
          eq(artifactObjectTable.serviceProfileId, props.principalId),
          eq(artifactObjectTable.sha256, props.sha256),
        ),
      )
      .limit(1);
    return row === undefined
      ? null
      : {
          principalId: row.serviceProfileId,
          sha256: row.sha256,
          bytes: row.bytes,
          mediaType: row.mediaType,
          objectKey: row.objectKey,
        };
  }

  async record(props: {
    principalId: string;
    sha256: string;
    bytes: number;
    mediaType: ArtifactMediaType;
  }): Promise<ArtifactObjectRecord> {
    await this.database.orm
      .insert(artifactObjectTable)
      .values({
        serviceProfileId: props.principalId,
        sha256: props.sha256,
        bytes: props.bytes,
        mediaType: props.mediaType,
        objectKey: ArtifactObjectKeys.of(props),
      })
      .onConflictDoNothing();
    const record = await this.find(props);
    if (record === null) {
      throw new TypeError('The recorded artifact object is missing');
    }
    return record;
  }
}
