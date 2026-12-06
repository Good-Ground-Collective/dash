import { z } from 'zod';

import {
  artifactContentMaxBytes,
  artifactUploadHeadersSchema,
  artifactUploadHeadroomBytes,
  artifactUploadParamsSchema,
  artifactUploadRefusedSchema,
  artifactUploadStoredSchema,
} from '#src/artifacts/contracts/artifact-uploads.ts';
import type { ArtifactUploads } from '#src/artifacts/services/artifact-uploads/artifact-uploads.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const artifactUploadRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  uploads: z.custom<ArtifactUploads>(),
});

const uploadBodyLimitBytes =
  artifactContentMaxBytes + artifactUploadHeadroomBytes;

/** A request without a body reaches the handler without one, and fails the hash check. */
const rawBodySchema = z.instanceof(Buffer).catch(Buffer.alloc(0));

/**
 * `PUT /api/agents/:reporterName/artifacts/:sha256`, for a service account key with `heartbeat:write`: a
 * forwarder uploads the raw bytes of one artifact variant before it posts the `agent.artifact` that names it,
 * as `application/octet-stream` with the media type in `X-Artifact-Media-Type`. New content answers 201 and content
 * already held answers 200. Content over 2 MiB, of a media type `agent.artifact` does not allow, or that does not
 * hash to the path answers 422 with the issue. `HEAD` on the same path answers 200 when the key's principal holds the
 * content and 404 when it does not, so a forwarder skips what Dash has. A bench key may upload for any name and an
 * agent key only for its own, as for heartbeats.
 */
export class ArtifactUploadRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly uploads: ArtifactUploads;

  constructor(props: z.input<typeof artifactUploadRoutesPropsSchema>) {
    const parsed = artifactUploadRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.uploads = parsed.uploads;
  }

  /** Registers the routes in their own scope, whose only body parser keeps the bytes as a `Buffer`. */
  register(app: ZodFastifyInstance): void {
    void app.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser(
        'application/octet-stream',
        { parseAs: 'buffer', bodyLimit: uploadBodyLimitBytes },
        (_request, body, done) => {
          done(null, body);
        },
      );
      this.route(scope);
    });
  }

  private route(scope: ZodFastifyInstance): void {
    scope.put(
      '/api/agents/:reporterName/artifacts/:sha256',
      {
        config: RouteWrites.machine(
          'An agent forwarder uploads artifact content with a heartbeat:write API key.',
        ),
        bodyLimit: uploadBodyLimitBytes,
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: artifactUploadParamsSchema,
          headers: artifactUploadHeadersSchema,
          body: rawBodySchema,
          response: {
            200: artifactUploadStoredSchema,
            201: artifactUploadStoredSchema,
            422: artifactUploadRefusedSchema,
          },
        },
      },
      async (request, reply) => {
        const result = await this.uploads.upload({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          sha256: request.params.sha256,
          mediaType: request.headers['x-artifact-media-type'],
          body: request.body,
        });
        if (result.outcome === 'refused') {
          return reply
            .code(422)
            .send({ issue: result.issue, message: result.message });
        }
        return reply
          .code(result.outcome === 'created' ? 201 : 200)
          .send({ sha256: result.sha256, bytes: result.bytes });
      },
    );

    scope.head(
      '/api/agents/:reporterName/artifacts/:sha256',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: { params: artifactUploadParamsSchema },
      },
      async (request, reply) => {
        const held = await this.uploads.holds({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          sha256: request.params.sha256,
        });
        return reply.code(held ? 200 : 404).send();
      },
    );
  }
}
