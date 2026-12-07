import { z } from 'zod';

import {
  artifactCommentRequestSchema,
  artifactCommentResponseSchema,
  artifactCommentsResponseSchema,
  type ArtifactCommentResponse,
} from '#src/artifacts/contracts/artifact-comment-request.ts';
import type { ArtifactCommentRecord } from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentSignInRequiredError } from '#src/artifacts/errors.ts';
import type { ArtifactCommenting } from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const artifactParamsSchema = z.object({ artifactId: z.uuid() });

const artifactCommentsRoutesPropsSchema = z.object({
  commenting: z.custom<ArtifactCommenting>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * The comments a signed-in person makes on the artifacts their agents made: `POST` and `GET` on
 * `/api/artifacts/:artifactId/comments`, and `POST .../comments/:commentId/resolve`. Writes are
 * JSON from a Dash web origin only. An artifact that is not the person's answers 404, the same as
 * one that does not exist. A text anchor on an artifact that is not a `document` answers 400.
 */
export class ArtifactCommentsRoutes {
  private readonly commenting: ArtifactCommenting;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof artifactCommentsRoutesPropsSchema>) {
    const parsed = artifactCommentsRoutesPropsSchema.parse(props);
    this.commenting = parsed.commenting;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerPost(app);
    this.registerList(app);
    this.registerResolve(app);
  }

  private registerPost(app: ZodFastifyInstance): void {
    app.post(
      '/api/artifacts/:artifactId/comments',
      {
        config: RouteWrites.browser(),
        schema: {
          params: artifactParamsSchema,
          body: artifactCommentRequestSchema,
          response: { 201: artifactCommentResponseSchema },
        },
      },
      async (request, reply) => {
        const userId = await this.signedInUser(request);
        const comment = await this.commenting.post({
          userId,
          artifactId: request.params.artifactId,
          request: request.body,
        });
        return reply.code(201).send(ArtifactCommentsRoutes.present(comment));
      },
    );
  }

  private registerList(app: ZodFastifyInstance): void {
    app.get(
      '/api/artifacts/:artifactId/comments',
      {
        schema: {
          params: artifactParamsSchema,
          response: { 200: artifactCommentsResponseSchema },
        },
      },
      async (request) => {
        const userId = await this.signedInUser(request);
        const comments = await this.commenting.list({
          userId,
          artifactId: request.params.artifactId,
        });
        return {
          comments: comments.map((comment) =>
            ArtifactCommentsRoutes.present(comment),
          ),
        };
      },
    );
  }

  private registerResolve(app: ZodFastifyInstance): void {
    app.post(
      '/api/artifacts/:artifactId/comments/:commentId/resolve',
      {
        config: RouteWrites.browser(),
        schema: {
          params: artifactParamsSchema.extend({
            commentId: z.uuid(),
          }),
          response: { 200: artifactCommentResponseSchema },
        },
      },
      async (request) => {
        const userId = await this.signedInUser(request);
        const comment = await this.commenting.resolve({
          userId,
          artifactId: request.params.artifactId,
          commentId: request.params.commentId,
        });
        return ArtifactCommentsRoutes.present(comment);
      },
    );
  }

  private async signedInUser(
    request: Parameters<SignedInPerson['of']>[0],
  ): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ArtifactCommentSignInRequiredError();
    }
    return userId;
  }

  private static present(
    comment: ArtifactCommentRecord,
  ): ArtifactCommentResponse {
    return {
      id: comment.id,
      artifactId: comment.artifactId,
      version: comment.version,
      variantKey: comment.variantKey,
      authorUserId: comment.authorUserId,
      authorName: comment.authorName,
      body: comment.body,
      anchor: comment.anchor,
      textAnchor: comment.textAnchor,
      number: comment.number,
      status: comment.status,
      addressedInVersion: comment.addressedInVersion,
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt.toISOString(),
    };
  }
}
