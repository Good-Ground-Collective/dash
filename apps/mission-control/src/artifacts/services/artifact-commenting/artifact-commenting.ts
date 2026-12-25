import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ArtifactCommentRequest } from '#src/artifacts/contracts/artifact-comment-request.ts';
import type { ArtifactCommentRecord } from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentEvents } from '#src/artifacts/definitions/artifact-comment-events/artifact-comment-events.ts';
import {
  ArtifactCommentNotFoundError,
  ArtifactTextAnchorNotAllowedError,
} from '#src/artifacts/errors.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const publishingArtifactCommentingPropsSchema = z.object({
  comments: z.custom<ArtifactComments>(),
  liveEvents: z.custom<LiveEvents>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'memberIds'>>(),
});

/** What a member of a workspace does with comments on the workspace's artifacts. Each method rejects with `ArtifactCommentNotFoundError` for an artifact of another workspace, or a comment that is not on the artifact. `post` also rejects with `ArtifactTextAnchorNotAllowedError` for a text anchor on a version that is not a `document`. */
export interface ArtifactCommenting {
  /** Stores a new `open` comment by `userId`, waiting for delivery to the agent, and tells every member of the workspace that the comments changed. */
  post(props: {
    userId: string;
    workspaceId: string;
    artifactId: string;
    request: ArtifactCommentRequest;
  }): Promise<ArtifactCommentRecord>;
  /** Every comment on the artifact, oldest first. */
  list(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[]>;
  /** Resolves a comment, telling every member of the workspace that the comments changed unless it was already resolved. */
  resolve(props: {
    workspaceId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ArtifactCommentRecord>;
}

export class PublishingArtifactCommenting implements ArtifactCommenting {
  private readonly comments: ArtifactComments;
  private readonly liveEvents: LiveEvents;
  private readonly workspaces: Pick<WorkspaceRepository, 'memberIds'>;

  constructor(props: z.input<typeof publishingArtifactCommentingPropsSchema>) {
    const parsed = publishingArtifactCommentingPropsSchema.parse(props);
    this.comments = parsed.comments;
    this.liveEvents = parsed.liveEvents;
    this.workspaces = parsed.workspaces;
  }

  async post(props: {
    userId: string;
    workspaceId: string;
    artifactId: string;
    request: ArtifactCommentRequest;
  }): Promise<ArtifactCommentRecord> {
    const { request, workspaceId, artifactId } = props;
    const memberIds = await this.workspaces.memberIds({ workspaceId });

    const result = await this.comments.post({
      id: randomUUID(),
      workspaceId,
      authorUserId: props.userId,
      artifactId,
      version: request.version,
      variantKey: request.variantKey ?? null,
      body: request.body,
      anchor: request.anchor ?? null,
      textAnchor: request.textAnchor ?? null,
    });
    if (result.outcome === 'notFound') {
      throw new ArtifactCommentNotFoundError();
    }
    if (result.outcome === 'textAnchorNotAllowed') {
      throw new ArtifactTextAnchorNotAllowedError();
    }

    this.announce({ memberIds, artifactId });
    return result.comment;
  }

  async list(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[]> {
    const comments = await this.comments.listInWorkspace(props);
    if (comments === null) {
      throw new ArtifactCommentNotFoundError();
    }
    return comments;
  }

  async resolve(props: {
    workspaceId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ArtifactCommentRecord> {
    const memberIds = await this.workspaces.memberIds({
      workspaceId: props.workspaceId,
    });

    const result = await this.comments.resolve(props);
    if (result.outcome === 'notFound') {
      throw new ArtifactCommentNotFoundError();
    }

    if (result.outcome === 'resolved') {
      this.announce({ memberIds, artifactId: props.artifactId });
    }
    return result.comment;
  }

  /** Takes the members as they were read before the write, so that failing to read them never turns a stored comment into an error the person would retry. */
  private announce(props: {
    memberIds: readonly string[];
    artifactId: string;
  }): void {
    for (const userId of props.memberIds) {
      this.liveEvents.publish(
        ArtifactCommentEvents.changed({
          userId,
          artifactId: props.artifactId,
        }),
      );
    }
  }
}
