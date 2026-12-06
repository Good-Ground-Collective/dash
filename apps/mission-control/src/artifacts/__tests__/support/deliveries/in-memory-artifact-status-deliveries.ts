import { z } from 'zod';

import type {
  ArtifactRecord,
  ArtifactStatusRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';

const inMemoryArtifactStatusDeliveriesPropsSchema = z.object({
  artifacts: z.custom<ReadonlyMap<string, ArtifactRecord>>(),
  versions: z.custom<readonly ArtifactVersionRecord[]>(),
});

/** Which verdicts wait for an agent's inbox, over the artifacts and versions an `InMemoryArtifacts` holds, which it keeps live: later versions are seen as they are recorded. */
export class InMemoryArtifactStatusDeliveries {
  private readonly artifacts: ReadonlyMap<string, ArtifactRecord>;
  private readonly versions: readonly ArtifactVersionRecord[];
  private readonly delivered = new Set<string>();

  constructor(
    props: z.input<typeof inMemoryArtifactStatusDeliveriesPropsSchema>,
  ) {
    const parsed = inMemoryArtifactStatusDeliveriesPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.versions = parsed.versions;
  }

  waiting(props: {
    principalId: string;
    limit: number;
  }): ArtifactStatusRecord[] {
    return this.versions
      .filter((version) => this.awaitsDelivery(version, props.principalId))
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.id.localeCompare(right.id),
      )
      .slice(0, props.limit)
      .flatMap((version) => {
        const artifact = this.artifacts.get(version.artifactId);
        return version.status === 'pending' || artifact === undefined
          ? []
          : [
              {
                versionId: version.id,
                artifactId: version.artifactId,
                sessionId: artifact.sessionId,
                version: version.version,
                state: version.status,
                problems: version.problems ?? [],
                reportedAt: version.createdAt,
              },
            ];
      });
  }

  markDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): string[] {
    const delivered = this.versions
      .filter(
        (version) =>
          props.versionIds.includes(version.id) &&
          this.awaitsDelivery(version, props.principalId),
      )
      .map((version) => version.id);
    for (const id of delivered) {
      this.delivered.add(id);
    }
    return delivered;
  }

  private awaitsDelivery(
    version: ArtifactVersionRecord,
    principalId: string,
  ): boolean {
    return (
      version.status !== 'pending' &&
      !this.delivered.has(version.id) &&
      this.artifacts.get(version.artifactId)?.principalId === principalId
    );
  }
}
