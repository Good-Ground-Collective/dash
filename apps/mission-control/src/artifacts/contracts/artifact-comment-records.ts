import type { ArtifactComment } from '@good-ground-collective/agentic-communication-standards';

import type { ArtifactCommentStatus } from '#src/artifacts/definitions/artifact-comment-statuses/artifact-comment-statuses.ts';

export type ArtifactCommentAnchor = NonNullable<
  ArtifactComment['payload']['anchor']
>;

export type ArtifactCommentTextAnchor = NonNullable<
  ArtifactComment['payload']['textAnchor']
>;

/** One comment on an artifact as the thread rail shows it. */
export interface ArtifactCommentRecord {
  id: string;
  artifactId: string;
  version: number;
  variantKey: string | null;
  authorUserId: string;
  authorName: string;
  body: string;
  anchor: ArtifactCommentAnchor | null;
  textAnchor: ArtifactCommentTextAnchor | null;
  number: number;
  status: ArtifactCommentStatus;
  addressedInVersion: number | null;
  deliveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A comment waiting for the agent's inbox, with the artifact's session and question that the `artifact.comment` names. */
export interface ArtifactCommentDelivery {
  comment: ArtifactCommentRecord;
  sessionId: string;
  questionId: string | null;
}
