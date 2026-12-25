import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import {
  artifactOriginVersionResponseSchema,
  type ArtifactOriginVersionResponse,
} from '#src/artifacts/contracts/artifact-origin-version.ts';
import { ArtifactVersionNotFoundError } from '#src/artifacts/errors.ts';
import type { ArtifactOriginVersions } from '#src/artifacts/repositories/artifact-origin-versions/artifact-origin-versions.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const versionParamsSchema = z.object({ versionId: z.uuid() });

const artifactOriginRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  versions: z.custom<ArtifactOriginVersions>(),
});

/**
 * `GET /api/artifact-origin/versions/:versionId`, for the artifact origin's own key with `artifact:serve`. It answers what the origin needs to serve an accepted version: the variants with their hashes, media types and bucket object keys. A version that is not accepted, or does not exist, answers 404. It is a system reader that reads across workspaces: the origin serves content by unguessable version id, whichever workspace published it.
 */
export class ArtifactOriginRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly versions: ArtifactOriginVersions;

  constructor(props: z.input<typeof artifactOriginRoutesPropsSchema>) {
    const parsed = artifactOriginRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.versions = parsed.versions;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/artifact-origin/versions/:versionId',
      {
        onRequest: this.authentication.requireForAnyAccount('artifact:serve'),
        schema: {
          params: versionParamsSchema,
          response: { 200: artifactOriginVersionResponseSchema },
        },
      },
      async (request) => {
        const version = await this.versions.findAccepted({
          versionId: request.params.versionId,
        });
        if (version === null) {
          throw new ArtifactVersionNotFoundError();
        }
        const response: ArtifactOriginVersionResponse = {
          versionId: version.versionId,
          kind: version.kind,
          variants: version.variants.map((variant) => ({
            key: variant.key,
            mediaType: variant.mediaType,
            sha256: variant.sha256,
            bytes: variant.bytes,
            objectKey: ArtifactObjectKeys.of({
              principalId: version.principalId,
              sha256: variant.sha256,
            }),
          })),
        };
        return response;
      },
    );
  }
}
