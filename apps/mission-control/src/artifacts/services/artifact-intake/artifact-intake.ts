import type { AgentArtifact } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type {
  ArtifactObjectRecord,
  ArtifactProblem,
  ArtifactRecord,
  ArtifactVariant,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactAudiences } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import { scannedArtifactMediaTypes } from '#src/artifacts/definitions/artifact-kind-media-types/artifact-kind-media-types.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import type {
  ArtifactVersionInput,
  Artifacts,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ArtifactIntakeResult } from '#src/artifacts/services/artifact-intake/artifact-intake-result.ts';
import type { ArtifactRenderPlanning } from '#src/artifacts/services/artifact-render-planning/artifact-render-planning.ts';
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
  planning: z.custom<ArtifactRenderPlanning>(),
  verdicts: z.custom<ArtifactVerdicts>(),
});

export interface ArtifactIntake {
  /** The hashes, without repeats and in the order the messages name them, of content the principal has not uploaded. */
  missingContent(props: {
    principalId: string;
    messages: AgentArtifact[];
  }): Promise<string[]>;
  /** Records the version, in `workspaceId` when it is the artifact's first, and checks its content. It is settled as rejected with the problems found, or as accepted when nothing needs a renderer, and the verdicts are told so; otherwise it stays pending until its renders settle. Taking in the same message again changes nothing, unless the first time stopped before the version was settled, in which case it settles it now. The content must have been uploaded; see `missingContent`. */
  take(props: {
    principalId: string;
    workspaceId: string;
    message: AgentArtifact;
  }): Promise<ArtifactIntakeResult>;
}

/** Takes in artifact versions an agent reports, and keeps only the ones that pass static validation and rendering fit to show. A version that passes static validation stays pending while a renderer checks it; the verdict comes when its renders settle, or at once when it needs no browser. */
export class StoredArtifactIntake implements ArtifactIntake {
  private readonly objects: ArtifactObjects;
  private readonly artifacts: Artifacts;
  private readonly store: ObjectStore | null;
  private readonly validation: ArtifactValidation;
  private readonly planning: ArtifactRenderPlanning;
  private readonly verdicts: ArtifactVerdicts;

  constructor(props: z.input<typeof storedArtifactIntakePropsSchema>) {
    const parsed = storedArtifactIntakePropsSchema.parse(props);
    this.objects = parsed.objects;
    this.artifacts = parsed.artifacts;
    this.store = parsed.store;
    this.validation = parsed.validation;
    this.planning = parsed.planning;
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
    workspaceId: string;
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
      const { artifact, version } = recorded;
      const current = await this.settleDuplicate({
        principalId,
        artifact,
        version,
      });
      return {
        kind: 'duplicate',
        artifactId: artifact.id,
        version: current.version,
        status: current.status,
      };
    }
    if (recorded.outcome !== 'recorded') {
      return {
        kind: 'id-in-use',
        message:
          'The message id or the artifact version is held by another message.',
      };
    }

    const settled = await this.settleAndTell({
      principalId,
      artifact: recorded.artifact,
      version: recorded.version,
    });
    return {
      kind: 'recorded',
      artifactId: recorded.artifact.id,
      version: settled.version,
      status: settled.status,
    };
  }

  /** Settles a version a first delivery left pending. For one already settled, makes sure the verdict reached whatever waits on it, which a first delivery that failed after settling will not have done. */
  private async settleDuplicate(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  }): Promise<ArtifactVersionRecord> {
    const { version } = props;
    if (version.status === 'pending') {
      return this.settleAndTell(props);
    }
    await this.verdicts.settled({
      principalId: props.principalId,
      artifact: props.artifact,
      version,
      redelivery: true,
    });
    await this.artifacts.markVerdictDelivered({ versionId: version.id });
    return version;
  }

  private async settleAndTell(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  }): Promise<ArtifactVersionRecord> {
    const settled = await this.settle(props);
    if (settled.status !== 'pending') {
      await this.verdicts.settled({
        principalId: props.principalId,
        artifact: props.artifact,
        version: settled,
      });
      await this.artifacts.markVerdictDelivered({ versionId: settled.id });
    }
    return settled;
  }

  private async settle(props: {
    principalId: string;
    version: ArtifactVersionRecord;
  }): Promise<ArtifactVersionRecord> {
    const { version } = props;
    const stored = await Promise.all(
      version.variants.map((variant) =>
        this.objects.find({
          principalId: props.principalId,
          sha256: variant.sha256,
        }),
      ),
    );
    const mismatches = version.variants.flatMap((variant, index) =>
      StoredArtifactIntake.mismatchOf({ variant, stored: stored[index] }),
    );
    if (mismatches.length > 0) {
      return this.verdict({ versionId: version.id, problems: mismatches });
    }

    const problems = this.validation.validate({
      kind: version.kind,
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
    if (problems.length > 0) {
      return this.verdict({ versionId: version.id, problems });
    }

    const plan = await this.planning.plan({
      principalId: props.principalId,
      version,
    });
    return plan.kind === 'awaiting'
      ? version
      : this.verdict({ versionId: version.id, problems: plan.problems });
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

  /** A problem for a variant whose content was uploaded as another media type or size than the envelope declares, so what is stored is never judged by what it claims not to be. */
  private static mismatchOf(props: {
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
}
