import {
  type ArtifactComment,
  artifactComment,
} from '@good-ground-collective/agentic-communication-standards';

import type {
  ArtifactCommentDelivery,
  ArtifactCommentRecord,
} from '#src/artifacts/contracts/artifact-comment-records.ts';

/** The `artifact.comment` Dash writes into an agent's inbox for a comment a person made. */
export class ArtifactCommentEnvelopes {
  /** The comment as an envelope whose id is the comment's own and whose time is when it was posted, so rebuilding it gives the same envelope. The body is the text as written. */
  static of(delivery: ArtifactCommentDelivery): ArtifactComment {
    const { comment } = delivery;
    const payload: ArtifactComment['payload'] = {
      sessionId: delivery.sessionId,
      artifactId: comment.artifactId,
      artifactVersion: comment.version,
      body: comment.body,
      author: { displayName: comment.authorName },
    };
    if (delivery.questionId !== null) {
      payload.questionId = delivery.questionId;
    }
    if (comment.variantKey !== null) {
      payload.variantKey = comment.variantKey;
    }
    if (comment.anchor !== null) {
      payload.anchor = comment.anchor;
    }

    if (comment.textAnchor !== null) {
      payload.textAnchor = comment.textAnchor;
    }

    return artifactComment.schema.parse({
      schemaVersion: artifactComment.version,
      kind: artifactComment.kind,
      id: comment.id,
      emittedAt: comment.createdAt.toISOString(),
      payload,
    });
  }

  /** The inbox file that holds one comment. */
  static fileNameOf(comment: ArtifactCommentRecord): string {
    return `${comment.id}.comment.json`;
  }
}
