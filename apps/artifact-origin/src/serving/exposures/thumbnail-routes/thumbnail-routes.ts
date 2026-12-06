import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { thumbnailParamsSchema } from '#src/serving/contracts/frame-request.ts';
import { ThumbnailObjectKey } from '#src/serving/definitions/thumbnail-object-key/thumbnail-object-key.ts';
import { ArtifactNotFoundError } from '#src/serving/errors.ts';
import type { ArtifactBytes } from '#src/serving/services/artifact-bytes/artifact-bytes.ts';

const thumbnailRoutesPropsSchema = z.object({
  bytes: z.custom<ArtifactBytes>(),
});

/**
 * `GET /t/:sha256.png`: a rendered thumbnail, streamed from the bucket. Its content hash names it, so the answer never changes and may be cached for good. A name that is not a hash, and a hash with no thumbnail, answer 404.
 */
export class ThumbnailRoutes {
  private readonly bytes: ArtifactBytes;

  constructor(props: z.input<typeof thumbnailRoutesPropsSchema>) {
    this.bytes = thumbnailRoutesPropsSchema.parse(props).bytes;
  }

  register(app: FastifyInstance): void {
    app.get('/t/:file', async (request, reply) => {
      const params = thumbnailParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new ArtifactNotFoundError();
      }
      const thumbnail = await this.bytes.stream({
        key: ThumbnailObjectKey.of({ sha256: params.data.file }),
      });
      if (thumbnail === null) {
        throw new ArtifactNotFoundError();
      }

      reply
        .header('content-type', 'image/png')
        .header('cache-control', 'public, max-age=31536000, immutable');
      if (thumbnail.contentLength !== null) {
        reply.header('content-length', thumbnail.contentLength);
      }
      return reply.send(thumbnail.body);
    });
  }
}
