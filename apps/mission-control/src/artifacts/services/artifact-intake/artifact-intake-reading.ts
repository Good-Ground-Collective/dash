import type { AgentArtifact } from '@good-ground-collective/agentic-communication-standards';

import type {
  ArtifactObjectRecord,
  ArtifactProblem,
  ArtifactVariant,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactAudiences } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import type { ArtifactVersionInput } from '#src/artifacts/repositories/artifacts/artifacts.ts';

/**
 * Reads an `agent.artifact` message as the version to record, and checks it against what was
 * uploaded.
 */
export class ArtifactIntakeReading {
  static versionOf(props: {
    principalId: string;
    workspaceId: string;
    message: AgentArtifact;
  }): ArtifactVersionInput {
    const { message } = props;
    const { payload } = message;
    return {
      principalId: props.principalId,
      workspaceId: props.workspaceId,
      versionId: message.id,
      artifactId: payload.artifactId,
      sessionId: payload.sessionId,
      agentId: payload.agentId ?? null,
      title: payload.title,
      kind: payload.kind,
      links: payload.links ?? null,
      audience: ArtifactAudiences.of(payload.audience),
      version: payload.version,
      widths: payload.widths,
      variants: payload.variants.map((variant) =>
        ArtifactIntakeReading.variantOf(variant),
      ),
      addresses: payload.addresses ?? [],
    };
  }

  /**
   * A problem for a variant whose content was uploaded as another media type or size than the
   * envelope declares, so what is stored is never judged by what it claims not to be.
   */
  static mismatchOf(props: {
    variant: ArtifactVariant;
    stored: ArtifactObjectRecord | null | undefined;
  }): ArtifactProblem[] {
    const { variant, stored } = props;
    if (
      stored === null ||
      stored === undefined ||
      (stored.mediaType === variant.mediaType && stored.bytes === variant.bytes)
    ) {
      return [];
    }
    return [
      {
        code: 'hash-mismatch',
        message: `Variant “${variant.key}” is declared as ${variant.mediaType}, ${variant.bytes} bytes, but its content was uploaded as ${stored.mediaType}, ${stored.bytes} bytes.`,
      },
    ];
  }

  private static variantOf(
    variant: AgentArtifact['payload']['variants'][number],
  ): ArtifactVariant {
    const kept: ArtifactVariant = {
      key: variant.key,
      label: variant.label,
      sha256: variant.content.sha256,
      bytes: variant.content.bytes,
      mediaType: variant.content.mediaType,
    };
    if (variant.description !== undefined) {
      kept.description = variant.description;
    }
    return kept;
  }
}
