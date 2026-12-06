import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type {
  ArtifactMediaType,
  ArtifactObjectRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';

/** Content objects held in memory, with the same rules as the Postgres repository. */
export class InMemoryArtifactObjects implements ArtifactObjects {
  readonly stored = new Map<string, ArtifactObjectRecord>();

  async has(props: { principalId: string; sha256: string }): Promise<boolean> {
    return this.stored.has(ArtifactObjectKeys.of(props));
  }

  async find(props: {
    principalId: string;
    sha256: string;
  }): Promise<ArtifactObjectRecord | null> {
    return this.stored.get(ArtifactObjectKeys.of(props)) ?? null;
  }

  async record(props: {
    principalId: string;
    sha256: string;
    bytes: number;
    mediaType: ArtifactMediaType;
  }): Promise<ArtifactObjectRecord> {
    const objectKey = ArtifactObjectKeys.of(props);
    const existing = this.stored.get(objectKey);
    if (existing !== undefined) {
      return existing;
    }
    const record: ArtifactObjectRecord = {
      principalId: props.principalId,
      sha256: props.sha256,
      bytes: props.bytes,
      mediaType: props.mediaType,
      objectKey,
    };
    this.stored.set(objectKey, record);
    return record;
  }
}
