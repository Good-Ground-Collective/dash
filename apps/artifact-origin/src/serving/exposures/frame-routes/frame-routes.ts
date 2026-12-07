import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  frameParamsSchema,
  frameQuerySchema,
} from '#src/serving/contracts/frame-request.ts';
import { ArtifactNotFoundError } from '#src/serving/errors.ts';
import type { ArtifactBytes } from '#src/serving/services/artifact-bytes/artifact-bytes.ts';
import type { ArtifactVersions } from '#src/serving/services/artifact-versions/artifact-versions.ts';
import type { FrameWrapper } from '#src/serving/services/frame-wrapping/frame-wrapper.ts';

const frameRoutesPropsSchema = z.object({
  versions: z.custom<ArtifactVersions>(),
  bytes: z.custom<ArtifactBytes>(),
  wrapper: z.custom<FrameWrapper>(),
});

/**
 * `GET /v/:versionId/:variantKey?theme&mode&width&nonce`: the wrapper document for one variant of an accepted version. An HTML variant arrives inside the kit and the bridge, an image as a page showing it at its natural size, and Markdown, document and Mermaid variants as pages Dash writes around them (a `document` as a reading page whose blocks carry their source lines). An id that names nothing and a variant the version lacks answer 404.
 */
export class FrameRoutes {
  private readonly versions: ArtifactVersions;
  private readonly bytes: ArtifactBytes;
  private readonly wrapper: FrameWrapper;

  constructor(props: z.input<typeof frameRoutesPropsSchema>) {
    const parsed = frameRoutesPropsSchema.parse(props);
    this.versions = parsed.versions;
    this.bytes = parsed.bytes;
    this.wrapper = parsed.wrapper;
  }

  register(app: FastifyInstance): void {
    app.get('/v/:versionId/:variantKey', async (request, reply) => {
      const params = frameParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new ArtifactNotFoundError();
      }
      const frame = frameQuerySchema.parse(request.query);

      const version = await this.versions.find({
        versionId: params.data.versionId,
      });
      const variant = version?.variants.find(
        (candidate) => candidate.key === params.data.variantKey,
      );
      if (variant === undefined) {
        throw new ArtifactNotFoundError();
      }
      const content = await this.bytes.read({ key: variant.objectKey });
      if (content === null) {
        throw new ArtifactNotFoundError();
      }

      let document: string;
      if (variant.mediaType === 'text/html') {
        document = this.wrapper.html({
          html: new TextDecoder().decode(content),
          frame,
        });
      } else if (
        variant.mediaType === 'text/markdown' &&
        version?.kind === 'document'
      ) {
        document = this.wrapper.document({
          markdown: new TextDecoder().decode(content),
          frame,
        });
      } else if (variant.mediaType === 'text/markdown') {
        document = this.wrapper.markdown({
          markdown: new TextDecoder().decode(content),
          frame,
        });
      } else if (variant.mediaType === 'text/vnd.mermaid') {
        document = this.wrapper.mermaid({
          diagram: new TextDecoder().decode(content),
          frame,
        });
      } else if (variant.mediaType.startsWith('image/')) {
        document = this.wrapper.image({
          bytes: content,
          mediaType: variant.mediaType,
          frame,
        });
      } else {
        throw new ArtifactNotFoundError();
      }
      return reply
        .header('content-type', 'text/html; charset=utf-8')
        .header('cache-control', 'no-store')
        .send(document);
    });
  }
}
