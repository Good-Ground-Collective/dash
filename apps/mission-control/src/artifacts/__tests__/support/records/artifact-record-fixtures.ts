import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactAudience } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import type { ArtifactVersionStatus } from '#src/artifacts/definitions/artifact-version-statuses/artifact-version-statuses.ts';

/** Artifact records for tests that only pass them along. */
export class ArtifactRecordFixtures {
  static artifact(props: { id: string; principalId: string }): ArtifactRecord {
    return {
      id: props.id,
      principalId: props.principalId,
      sessionId: 'session-1',
      agentId: null,
      title: 'Synthetic mockup',
      kind: 'html',
      links: null,
      latestVersion: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  /** A version of the artifact that is accepted and made for the owner, unless `audience`, `status` or `version` say otherwise. */
  static version(props: {
    artifactId: string;
    audience?: ArtifactAudience;
    status?: ArtifactVersionStatus;
    version?: number;
  }): ArtifactVersionRecord {
    return {
      id: crypto.randomUUID(),
      artifactId: props.artifactId,
      version: props.version ?? 1,
      title: 'Synthetic mockup',
      kind: 'html',
      links: null,
      audience: props.audience ?? 'owner',
      widths: ['compact'],
      variants: [],
      addresses: [],
      status: props.status ?? 'accepted',
      problems: null,
      verdictDeliveredAt: null,
      createdAt: new Date(),
    };
  }
}
