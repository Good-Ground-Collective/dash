import type { FastifyRequest } from 'fastify';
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
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const artifactParamsSchema = z.object({ artifactId: z.uuid() });

const artifactCommentsRoutesPropsSchema = z.object({
  commenting: z.custom<ArtifactCommenting>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * The comments the members of a workspace make on its artifacts: `POST` and `GET` on
 * `/api/artifacts/:artifactId/comments`, and `POST .../comments/:commentId/resolve`. Writes are
 * JSON from a Dash web origin only. An artifact of another workspace answers 404, the same as one
 * that does not exist. A signed-out request answers 401, and a person with no active workspace
 * 409. A text anchor on a version that is not a `document` answers 400.
 */
export class ArtifactCommentsRoutes {
  private readonly commenting: ArtifactCommenting;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof artifactCommentsRoutesPropsSchema>) {
    const parsed = artifactCommentsRoutesPropsSchema.parse(props);
    this.commenting = parsed.commenting;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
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
        const { userId, workspaceId } = await this.signedInMember(request);
        const comment = await this.commenting.post({
          userId,
          workspaceId,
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
        const { workspaceId } = await this.signedInMember(request);
        const comments = await this.commenting.list({
          workspaceId,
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
        const { workspaceId } = await this.signedInMember(request);
        const comment = await this.commenting.resolve({
          workspaceId,
          artifactId: request.params.artifactId,
          commentId: request.params.commentId,
        });
        return ArtifactCommentsRoutes.present(comment);
      },
    );
  }

  private async signedInMember(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ArtifactCommentSignInRequiredError();
    }
    return member;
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
