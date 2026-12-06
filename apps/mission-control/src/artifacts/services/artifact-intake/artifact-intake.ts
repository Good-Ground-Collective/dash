import type { AgentArtifact } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type {
  ArtifactProblem,
  ArtifactVariant,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { scannedArtifactMediaTypes } from '#src/artifacts/definitions/artifact-kind-media-types/artifact-kind-media-types.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import type {
  ArtifactVersionInput,
  Artifacts,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ArtifactIntakeResult } from '#src/artifacts/services/artifact-intake/artifact-intake-result.ts';
import type { ArtifactValidation } from '#src/artifacts/services/artifact-validation/artifact-validation.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';

const storedArtifactIntakePropsSchema = z.object({
  objects: z.custom<ArtifactObjects>(),
  artifacts: z.custom<Artifacts>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where content is read from to check it. Null while artifact storage is not configured, when no content can have been uploaded.',
    ),
  validation: z.custom<ArtifactValidation>(),
  verdicts: z.custom<ArtifactVerdicts>(),
});

export interface ArtifactIntake {
  /** The hashes, without repeats and in the order the messages name them, of content the principal has not uploaded. */
  missingContent(props: {
    principalId: string;
    messages: AgentArtifact[];
  }): Promise<string[]>;
  /** Records the version, checks its content and settles it as accepted, or as rejected with the problems found, then tells the verdicts so. Taking in the same message again changes nothing and settles nothing. The content must have been uploaded; see `missingContent`. */
  take(props: {
    principalId: string;
    message: AgentArtifact;
  }): Promise<ArtifactIntakeResult>;
}

/** Takes in artifact versions an agent reports, and keeps only the ones that pass static validation fit to show. Rendering is not part of the check yet, so a version that passes is accepted here. */
export class StoredArtifactIntake implements ArtifactIntake {
  private readonly objects: ArtifactObjects;
  private readonly artifacts: Artifacts;
  private readonly store: ObjectStore | null;
  private readonly validation: ArtifactValidation;
  private readonly verdicts: ArtifactVerdicts;

  constructor(props: z.input<typeof storedArtifactIntakePropsSchema>) {
    const parsed = storedArtifactIntakePropsSchema.parse(props);
    this.objects = parsed.objects;
    this.artifacts = parsed.artifacts;
    this.store = parsed.store;
    this.validation = parsed.validation;
    this.verdicts = parsed.verdicts;
  }

  async missingContent(props: {
    principalId: string;
    messages: AgentArtifact[];
  }): Promise<string[]> {
    const hashes = [
      ...new Set(
        props.messages.flatMap(({ payload }) =>
          payload.variants.map(({ content }) => content.sha256),
        ),
      ),
    ];
    const held = await Promise.all(
      hashes.map(
        async (sha256) =>
          this.store !== null &&
          (await this.objects.has({ principalId: props.principalId, sha256 })),
      ),
    );
    return hashes.filter((_sha256, index) => !held[index]);
  }

  async take(props: {
    principalId: string;
    message: AgentArtifact;
  }): Promise<ArtifactIntakeResult> {
    const { principalId, message } = props;
    const { payload } = message;

    const existing = await this.artifacts.findForPrincipal({
      principalId,
      artifactId: payload.artifactId,
    });
    if (existing !== null && existing.sessionId !== payload.sessionId) {
      return {
        kind: 'id-in-use',
        message: 'The artifact was made in another session.',
      };
    }

    const recorded = await this.artifacts.recordVersion(
      StoredArtifactIntake.versionOf(props),
    );
    if (recorded.outcome === 'duplicate') {
      return {
        kind: 'duplicate',
        artifactId: recorded.artifact.id,
        version: recorded.version.version,
        status: recorded.version.status,
      };
    }
    if (recorded.outcome !== 'recorded') {
      return {
        kind: 'id-in-use',
        message:
          'The message id or the artifact version is held by another message.',
      };
    }

    const settled = await this.settle({
      principalId,
      kind: payload.kind,
      version: recorded.version,
    });
    await this.verdicts.settled({
      principalId,
      artifact: recorded.artifact,
      version: settled,
    });
    return {
      kind: 'recorded',
      artifactId: recorded.artifact.id,
      version: settled.version,
      status: settled.status,
    };
  }

  private async settle(props: {
    principalId: string;
    kind: AgentArtifact['payload']['kind'];
    version: ArtifactVersionRecord;
  }): Promise<ArtifactVersionRecord> {
    const { version } = props;
    const problems = this.validation.validate({
      kind: props.kind,
      variants: await Promise.all(
        version.variants.map(async ({ key, mediaType, sha256 }) => ({
          key,
          mediaType,
          content: await this.contentOf({
            principalId: props.principalId,
            sha256,
            mediaType,
          }),
        })),
      ),
    });
    return this.verdict({ versionId: version.id, problems });
  }

  private async verdict(props: {
    versionId: string;
    problems: ArtifactProblem[];
  }): Promise<ArtifactVersionRecord> {
    const outcome =
      props.problems.length === 0
        ? await this.artifacts.markAccepted({ versionId: props.versionId })
        : await this.artifacts.markRejected(props);
    if (outcome.outcome === 'notFound') {
      throw new TypeError('The recorded artifact version is missing');
    }
    return outcome.version;
  }

  private async contentOf(props: {
    principalId: string;
    sha256: string;
    mediaType: string;
  }): Promise<Uint8Array | null> {
    const scanned: readonly string[] = scannedArtifactMediaTypes;
    if (this.store === null || !scanned.includes(props.mediaType)) {
      return null;
    }
    const stored = await this.store.get(ArtifactObjectKeys.of(props));
    return stored?.bytes ?? null;
  }

  private static versionOf(props: {
    principalId: string;
    message: AgentArtifact;
  }): ArtifactVersionInput {
    const { message } = props;
    const { payload } = message;
    return {
      principalId: props.principalId,
      versionId: message.id,
      artifactId: payload.artifactId,
      sessionId: payload.sessionId,
      agentId: payload.agentId ?? null,
      questionId: null,
      title: payload.title,
      kind: payload.kind,
      links: payload.links ?? null,
      version: payload.version,
      widths: payload.widths,
      variants: payload.variants.map((variant) =>
        StoredArtifactIntake.variantOf(variant),
      ),
      addresses: payload.addresses ?? [],
    };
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
