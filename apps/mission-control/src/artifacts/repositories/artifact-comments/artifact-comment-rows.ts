import type { ArtifactCommentRecord } from '#src/artifacts/contracts/artifact-comment-records.ts';
import type { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';

/** Turns a comment row and its author's name into the record the thread rail reads. */
export class ArtifactCommentRows {
  static record(props: {
    comment: typeof artifactCommentTable.$inferSelect;
    authorName: string;
  }): ArtifactCommentRecord {
    const { comment } = props;
    return {
      id: comment.id,
      artifactId: comment.artifactId,
      version: comment.version,
      variantKey: comment.variantKey,
      authorUserId: comment.authorUserId,
      authorName: props.authorName,
      body: comment.body,
      anchor: comment.anchor,
      textAnchor: comment.textAnchor,
      number: comment.number,
      status: comment.status,
      addressedInVersion: comment.addressedInVersion,
      deliveredAt: comment.deliveredAt,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
    };
  }
}
