import {
  type ArtifactStatus,
  artifactStatus,
} from '@good-ground-collective/agentic-communication-standards';

import type {
  ArtifactStatusKey,
  ArtifactStatusRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { UuidV5 } from '#src/platform/services/uuid-v5/uuid-v5.ts';

const statusEnvelopeNamespace = '5f1d8d0e-2f0b-4d1c-9a43-7a1f6c2e8b90';

const longestProblemMessage = 500;

const mostProblems = 20;

/** The `artifact.status` Dash writes into an agent's inbox once a version has been accepted or rejected. */
export class ArtifactStatusEnvelopes {
  /** The envelope id of a verdict: the same for every delivery attempt, and different for each version and verdict. */
  static idOf(record: ArtifactStatusKey): string {
    return UuidV5.of({
      namespace: statusEnvelopeNamespace,
      name: `${record.versionId}:${record.state}`,
    });
  }

  /** The verdict as an envelope stamped with when its version arrived, so rebuilding it gives the same envelope. An accepted version carries `url`, its artifact's page under `webOrigin`; a rejected one has no page to link to. Problems beyond the first 20 are dropped, and messages are cut to the length the standards allow. */
  static of(record: ArtifactStatusRecord, webOrigin: string): ArtifactStatus {
    return artifactStatus.schema.parse({
      schemaVersion: artifactStatus.version,
      kind: artifactStatus.kind,
      id: ArtifactStatusEnvelopes.idOf(record),
      emittedAt: record.reportedAt.toISOString(),
      payload: {
        sessionId: record.sessionId,
        artifactId: record.artifactId,
        artifactVersion: record.version,
        state: record.state,
        url:
          record.state === 'accepted'
            ? new URL(`/artifacts/${record.artifactId}`, webOrigin).toString()
            : undefined,
        problems: record.problems.slice(0, mostProblems).map((problem) => ({
          code: problem.code,
          message: problem.message.slice(0, longestProblemMessage),
          width: problem.width,
        })),
      },
    });
  }

  /** The inbox file that holds the verdict on one version. */
  static fileNameOf(record: ArtifactStatusRecord): string {
    return `${record.artifactId}.v${record.version}.status.json`;
  }
}
