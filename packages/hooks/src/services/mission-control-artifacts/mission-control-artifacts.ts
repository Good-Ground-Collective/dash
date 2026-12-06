import type { agentArtifactMediaTypes } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { RelayConfig } from '#src/config/relay-config.js';
import {
  MissionControlRefusedKeyError,
  MissionControlUnavailableError,
} from '#src/errors.js';
import type { ApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';

const errorIdentifierSchema = z.string().regex(/^\w{1,64}$/);

const refusedUploadSchema = z.object({
  issue: z.enum(['too-large', 'hash-mismatch', 'unsupported-media-type']),
  message: z.string(),
});

const missionControlArtifactsPropsSchema = z.object({
  config: z.instanceof(RelayConfig),
  resolver: z
    .custom<ApiBaseResolver>()
    .optional()
    .describe(
      'Asked where Mission Control is after a request fails to connect, so a relay running when it moves keeps sending.',
    ),
  timeoutMs: z
    .int()
    .positive()
    .default(30_000)
    .describe('How long a `HEAD` may take, as long as a heartbeat batch.'),
  uploadTimeoutMs: z
    .int()
    .positive()
    .default(60_000)
    .describe('How long an upload of up to 2 MiB may take.'),
});

export type MissionControlArtifactsProps = z.input<
  typeof missionControlArtifactsPropsSchema
>;

/** What Mission Control did with an upload: it holds the content now, or it refused it for a reason the agent can act on. */
export type ArtifactUploadOutcome =
  | { outcome: 'stored' }
  | { outcome: 'refused'; issue: RefusedUpload['issue']; message: string };

type RefusedUpload = z.output<typeof refusedUploadSchema>;

/** Checks for and uploads artifact content on Mission Control's artifact routes with the relay's key. */
export class MissionControlArtifacts {
  private config: RelayConfig;
  private readonly resolver: ApiBaseResolver | undefined;
  private readonly timeoutMs: number;
  private readonly uploadTimeoutMs: number;

  constructor(props: MissionControlArtifactsProps) {
    const valid = missionControlArtifactsPropsSchema.parse(props);

    this.config = valid.config;
    this.resolver = valid.resolver;
    this.timeoutMs = valid.timeoutMs;
    this.uploadTimeoutMs = valid.uploadTimeoutMs;
  }

  /**
   * Whether Mission Control already holds the content with this lowercase hex digest. Throws
   * `MissionControlRefusedKeyError` on a 401 or 403 and `MissionControlUnavailableError` for anything
   * worth retrying.
   */
  async holds(sha256: string): Promise<boolean> {
    const response = await this.request(this.config.artifactUrl(sha256), {
      method: 'HEAD',
    });
    await response.body?.cancel();
    if (response.status === 200) {
      return true;
    }
    if (response.status === 404) {
      return false;
    }
    throw MissionControlArtifacts.unexpected(response);
  }

  /**
   * Uploads the raw bytes of one variant. A 201 or 200 is `stored`, a 422 is `refused` with its issue, and a 413 is `refused` as `too-large`.
   * Fails as `holds` does.
   */
  async upload(props: {
    sha256: string;
    mediaType: (typeof agentArtifactMediaTypes)[number];
    bytes: Buffer;
  }): Promise<ArtifactUploadOutcome> {
    const response = await this.request(
      this.config.artifactUrl(props.sha256),
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/octet-stream',
          'x-artifact-media-type': props.mediaType,
        },
        body: props.bytes,
      },
      this.uploadTimeoutMs,
    );

    if (response.status === 200 || response.status === 201) {
      await response.body?.cancel();
      return { outcome: 'stored' };
    }
    if (response.status === 413) {
      await response.body?.cancel();
      return {
        outcome: 'refused',
        issue: 'too-large',
        message: 'Mission Control refused the content as too large.',
      };
    }
    if (response.status === 422) {
      const refused = refusedUploadSchema.safeParse(
        await response.json().catch(() => undefined),
      );
      if (!refused.success) {
        throw new MissionControlUnavailableError({
          detail: 'its refusal of the upload did not say why',
        });
      }
      return { outcome: 'refused', ...refused.data };
    }
    throw MissionControlArtifacts.unexpected(response);
  }

  private async request(
    url: string,
    init: {
      method: string;
      headers?: Record<string, string>;
      body?: Buffer;
    },
    timeoutMs: number = this.timeoutMs,
  ): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          ...init.headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      this.config =
        (await this.resolver?.resolveConfig(this.config)) ?? this.config;
      throw new MissionControlUnavailableError({
        detail: MissionControlArtifacts.describe(cause),
        cause,
      });
    }
  }

  private static unexpected(response: Response): Error {
    void response.body?.cancel();
    if (response.status === 401 || response.status === 403) {
      return new MissionControlRefusedKeyError({ status: response.status });
    }
    return new MissionControlUnavailableError({
      detail: `it answered HTTP ${response.status}`,
    });
  }

  /**
   * Built from the error's name and code only: `fetch` messages can quote the request, key included,
   * and the detail ends up in relay.log.
   */
  private static describe(cause: unknown): string {
    const name = errorIdentifierSchema.safeParse(
      cause instanceof Error ? cause.name : undefined,
    ).data;
    const code = errorIdentifierSchema.safeParse(
      cause instanceof Error &&
        cause.cause instanceof Error &&
        'code' in cause.cause
        ? cause.cause.code
        : undefined,
    ).data;
    const reason = [name, code].filter(Boolean).join(', ');
    return reason === ''
      ? 'the request failed'
      : `the request failed (${reason})`;
  }
}
