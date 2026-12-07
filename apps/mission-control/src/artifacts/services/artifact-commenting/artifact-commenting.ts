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

const publishingArtifactCommentingPropsSchema = z.object({
  comments: z.custom<ArtifactComments>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** What a person does with comments on the artifacts their agents made. Each method rejects with `ArtifactCommentNotFoundError` for an artifact, or a comment, that is not theirs. `post` also rejects with `ArtifactTextAnchorNotAllowedError` for a text anchor on an artifact that is not a `document`. */
export interface ArtifactCommenting {
  /** Stores a new `open` comment, waiting for delivery to the agent, and tells the owner their comments changed. */
  post(props: {
    userId: string;
    artifactId: string;
    request: ArtifactCommentRequest;
  }): Promise<ArtifactCommentRecord>;
  /** Every comment on the artifact, oldest first. */
  list(props: {
    userId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[]>;
  /** Resolves a comment, telling the owner their comments changed unless it was already resolved. */
  resolve(props: {
    userId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ArtifactCommentRecord>;
}

export class PublishingArtifactCommenting implements ArtifactCommenting {
  private readonly comments: ArtifactComments;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingArtifactCommentingPropsSchema>) {
    const parsed = publishingArtifactCommentingPropsSchema.parse(props);
    this.comments = parsed.comments;
    this.liveEvents = parsed.liveEvents;
  }

  async post(props: {
    userId: string;
    artifactId: string;
    request: ArtifactCommentRequest;
  }): Promise<ArtifactCommentRecord> {
    const { request } = props;
    const result = await this.comments.post({
      id: randomUUID(),
      ownerUserId: props.userId,
      artifactId: props.artifactId,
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

    this.announce(props);
    return result.comment;
  }

  async list(props: {
    userId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[]> {
    const comments = await this.comments.listForOwner({
      ownerUserId: props.userId,
      artifactId: props.artifactId,
    });
    if (comments === null) {
      throw new ArtifactCommentNotFoundError();
    }
    return comments;
  }

  async resolve(props: {
    userId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ArtifactCommentRecord> {
    const result = await this.comments.resolve({
      ownerUserId: props.userId,
      artifactId: props.artifactId,
      commentId: props.commentId,
    });
    if (result.outcome === 'notFound') {
      throw new ArtifactCommentNotFoundError();
    }

    if (result.outcome === 'resolved') {
      this.announce(props);
    }
    return result.comment;
  }

  private announce(props: { userId: string; artifactId: string }): void {
    this.liveEvents.publish(ArtifactCommentEvents.changed(props));
  }
}
