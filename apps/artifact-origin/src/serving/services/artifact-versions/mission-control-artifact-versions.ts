import { z } from 'zod';

import {
  type ArtifactVersionMetadata,
  artifactVersionMetadataSchema,
} from '#src/serving/contracts/artifact-version-metadata.ts';
import { ArtifactUnavailableError } from '#src/serving/errors.ts';
import type { ArtifactVersions } from '#src/serving/services/artifact-versions/artifact-versions.ts';

const missionControlArtifactVersionsPropsSchema = z.object({
  baseUrl: z.url(),
  apiKey: z.string().min(1),
  foundCacheMilliseconds: z.number().int().min(0).default(60_000),
  missingCacheMilliseconds: z.number().int().min(0).default(10_000),
  maxCachedVersions: z.number().int().min(1).default(500),
});

interface CachedAnswer {
  expiresAt: number;
  metadata: ArtifactVersionMetadata | null;
}

/** Asks Mission Control which versions to serve, with its `artifact:serve` key, and remembers each answer for about a minute. A version that was not found is remembered only briefly, so one accepted a moment later shows soon. */
export class MissionControlArtifactVersions implements ArtifactVersions {
  private readonly props: z.output<
    typeof missionControlArtifactVersionsPropsSchema
  >;
  private readonly answers = new Map<string, CachedAnswer>();

  constructor(
    props: z.input<typeof missionControlArtifactVersionsPropsSchema>,
  ) {
    this.props = missionControlArtifactVersionsPropsSchema.parse(props);
  }

  async find(props: {
    versionId: string;
  }): Promise<ArtifactVersionMetadata | null> {
    const cached = this.answers.get(props.versionId);
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return cached.metadata;
    }

    const metadata = await this.ask(props.versionId);
    this.remember(props.versionId, metadata);
    return metadata;
  }

  private async ask(
    versionId: string,
  ): Promise<ArtifactVersionMetadata | null> {
    const url = `${this.props.baseUrl.replace(/\/+$/u, '')}/api/artifact-origin/versions/${encodeURIComponent(versionId)}`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { authorization: `Bearer ${this.props.apiKey}` },
      });
    } catch (cause) {
      throw new ArtifactUnavailableError({
        source: 'Mission Control',
        cause,
      });
    }

    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ArtifactUnavailableError({
        source: `Mission Control (answered ${response.status})`,
      });
    }
    const answer: unknown = await response.json().catch(() => null);
    const parsed = artifactVersionMetadataSchema.safeParse(answer);
    if (!parsed.success) {
      throw new ArtifactUnavailableError({
        source: 'Mission Control (answered an unknown shape)',
        cause: parsed.error,
      });
    }
    return parsed.data;
  }

  private remember(
    versionId: string,
    metadata: ArtifactVersionMetadata | null,
  ): void {
    const lifetime =
      metadata === null
        ? this.props.missingCacheMilliseconds
        : this.props.foundCacheMilliseconds;
    this.answers.delete(versionId);
    this.answers.set(versionId, {
      expiresAt: Date.now() + lifetime,
      metadata,
    });
    const oldest = this.answers.keys().next().value;
    if (this.answers.size > this.props.maxCachedVersions && oldest) {
      this.answers.delete(oldest);
    }
  }
}
