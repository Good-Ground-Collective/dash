import { createHash } from 'node:crypto';

import { agentArtifactMediaTypes } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type { ArtifactMediaType } from '#src/artifacts/contracts/artifact-records.ts';
import {
  type ArtifactUploadResult,
  artifactContentMaxBytes,
} from '#src/artifacts/contracts/artifact-uploads.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';

const storedArtifactUploadsPropsSchema = z.object({
  objects: z.custom<ArtifactObjects>(),
  store: z.custom<ObjectStore>(),
});

const mediaTypeSchema = z.enum(agentArtifactMediaTypes);

export interface ArtifactUploads {
  /** Keeps the content under the caller's principal when it is within the size cap, has an allowed media type and hashes to `sha256`. Content already kept is a `duplicate` and is not written again. The caller check is the mailbox route's. */
  upload(props: {
    caller: AgentCaller;
    reporterName: string;
    sha256: string;
    mediaType: string | undefined;
    body: Buffer;
  }): Promise<ArtifactUploadResult>;
  /** Whether the caller's principal already holds content with this hash. */
  holds(props: {
    caller: AgentCaller;
    reporterName: string;
    sha256: string;
  }): Promise<boolean>;
}

/** Keeps uploaded artifact content in the object store and notes it for the principal that sent it. */
export class StoredArtifactUploads implements ArtifactUploads {
  private readonly objects: ArtifactObjects;
  private readonly store: ObjectStore;

  constructor(props: z.input<typeof storedArtifactUploadsPropsSchema>) {
    const parsed = storedArtifactUploadsPropsSchema.parse(props);
    this.objects = parsed.objects;
    this.store = parsed.store;
  }

  async upload(props: {
    caller: AgentCaller;
    reporterName: string;
    sha256: string;
    mediaType: string | undefined;
    body: Buffer;
  }): Promise<ArtifactUploadResult> {
    AgentReporterGuard.check(props);
    const { principalId, workspaceId } = props.caller;
    const { sha256, body } = props;

    if (body.byteLength > artifactContentMaxBytes) {
      return {
        outcome: 'refused',
        issue: 'too-large',
        message: `Content may be at most ${artifactContentMaxBytes} bytes.`,
      };
    }
    const mediaType = mediaTypeSchema.safeParse(props.mediaType);
    if (!mediaType.success) {
      return {
        outcome: 'refused',
        issue: 'unsupported-media-type',
        message: `X-Artifact-Media-Type must be one of ${agentArtifactMediaTypes.join(', ')}.`,
      };
    }
    if (createHash('sha256').update(body).digest('hex') !== sha256) {
      return {
        outcome: 'refused',
        issue: 'hash-mismatch',
        message: 'The content does not hash to the sha256 in the path.',
      };
    }

    if (await this.objects.has({ workspaceId, principalId, sha256 })) {
      return { outcome: 'duplicate', sha256, bytes: body.byteLength };
    }
    await this.keep({
      workspaceId,
      principalId,
      sha256,
      mediaType: mediaType.data,
      body,
    });
    return { outcome: 'created', sha256, bytes: body.byteLength };
  }

  async holds(props: {
    caller: AgentCaller;
    reporterName: string;
    sha256: string;
  }): Promise<boolean> {
    AgentReporterGuard.check(props);
    return this.objects.has({
      workspaceId: props.caller.workspaceId,
      principalId: props.caller.principalId,
      sha256: props.sha256,
    });
  }

  private async keep(props: {
    workspaceId: string;
    principalId: string;
    sha256: string;
    mediaType: ArtifactMediaType;
    body: Buffer;
  }): Promise<void> {
    await this.store.put(
      ArtifactObjectKeys.of(props),
      props.body,
      props.mediaType,
    );
    await this.objects.record({
      workspaceId: props.workspaceId,
      principalId: props.principalId,
      sha256: props.sha256,
      bytes: props.body.byteLength,
      mediaType: props.mediaType,
    });
  }
}
