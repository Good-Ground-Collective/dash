import type { ArtifactKind } from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactAudience } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import type { ArtifactVersionInput } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Versions the gate tests record, which declare variants `a` and `b` in both widths. */
export class GateArtifactVersions {
  /** The version of `artifactId` recorded for `principalId`, titled `Login screen`, as an `html` artifact kept for the record, unless `title`, `kind` or `audience` say otherwise. */
  static input(props: {
    principalId: string;
    versionId: string;
    artifactId: string;
    version: number;
    title?: string;
    kind?: ArtifactKind;
    audience?: ArtifactAudience;
  }): ArtifactVersionInput {
    return {
      principalId: props.principalId,
      workspaceId: foundingWorkspaceId,
      versionId: props.versionId,
      artifactId: props.artifactId,
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      title: props.title ?? 'Login screen',
      kind: props.kind ?? 'html',
      links: null,
      audience: props.audience ?? 'record',
      version: props.version,
      widths: ['compact', 'wide'],
      variants: ['a', 'b'].map((key) => ({
        key,
        label: `Option ${key}`,
        sha256: key.repeat(64),
        bytes: 10,
        mediaType: 'text/html' as const,
      })),
      addresses: [],
    };
  }
}
