import { z } from 'zod';

import {
  artifactOwnerName,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type {
  ArtifactCommentDelivery,
  ArtifactCommentRecord,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import type {
  ArtifactCommentInput,
  ArtifactComments,
  PostCommentResult,
  ResolveCommentResult,
} from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';

const inMemoryArtifactCommentsPropsSchema = z.object({
  artifacts:
    z.custom<
      Pick<InMemoryArtifacts, 'find' | 'versions' | 'afterRecorded' | 'links'>
    >(),
  owners: z
    .record(z.string(), z.object({ userId: z.string(), name: z.string() }))
    .default({
      [artifactPrincipals.first]: {
        userId: artifactPrincipals.owner,
        name: artifactOwnerName,
      },
      [artifactPrincipals.second]: {
        userId: artifactPrincipals.owner,
        name: artifactOwnerName,
      },
    })
    .describe('The person who owns each reporting principal, by principal id.'),
});

/** Comments held in memory, with the same rules as the Postgres repository. */
export class InMemoryArtifactComments implements ArtifactComments {
  private readonly artifacts: Pick<
    InMemoryArtifacts,
    'find' | 'versions' | 'links'
  >;
  private readonly owners: Record<string, { userId: string; name: string }>;
  private stored: ArtifactCommentRecord[] = [];

  constructor(props: z.input<typeof inMemoryArtifactCommentsPropsSchema>) {
    const { artifacts, owners } =
      inMemoryArtifactCommentsPropsSchema.parse(props);
    this.artifacts = artifacts;
    this.owners = owners;
    artifacts.afterRecorded((version) => {
      this.stored = this.stored.map((comment) =>
        comment.artifactId === version.artifactId &&
        comment.status === 'open' &&
        version.addresses.includes(comment.id)
          ? {
              ...comment,
              status: 'addressed',
              addressedInVersion: version.version,
              updatedAt: new Date(),
            }
          : comment,
      );
    });
  }

  /** Makes `userId` the owner of the artifacts `principalId` reported, so they may comment on them. */
  knowOwner(props: {
    principalId: string;
    userId: string;
    name: string;
  }): void {
    this.owners[props.principalId] = {
      userId: props.userId,
      name: props.name,
    };
  }

  async post(props: ArtifactCommentInput): Promise<PostCommentResult> {
    const owner = await this.ownerOf(props);
    if (owner?.userId !== props.ownerUserId) {
      return { outcome: 'notFound' };
    }

    if (props.textAnchor !== null) {
      const versions = await this.artifacts.versions({
        artifactId: props.artifactId,
      });
      const commented = versions.find(
        ({ version }) => version === props.version,
      );
      if (commented?.kind !== 'document') {
        return { outcome: 'textAnchorNotAllowed' };
      }
    }

    const now = new Date();
    const comment: ArtifactCommentRecord = {
      id: props.id,
      artifactId: props.artifactId,
      version: props.version,
      variantKey: props.variantKey,
      authorUserId: props.ownerUserId,
      authorName: owner.name,
      body: props.body,
      anchor: props.anchor,
      textAnchor: props.textAnchor,
      number:
        Math.max(
          0,
          ...this.stored
            .filter((existing) => existing.artifactId === props.artifactId)
            .map((existing) => existing.number),
        ) + 1,
      status: 'open',
      addressedInVersion: null,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.stored.push(comment);
    return { outcome: 'posted', comment };
  }

  async listForOwner(props: {
    ownerUserId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[] | null> {
    if (!(await this.owns(props))) {
      return null;
    }
    return this.stored
      .filter((comment) => comment.artifactId === props.artifactId)
      .sort((left, right) => left.number - right.number);
  }

  async resolve(props: {
    ownerUserId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ResolveCommentResult> {
    const index = this.stored.findIndex(
      (comment) =>
        comment.id === props.commentId &&
        comment.artifactId === props.artifactId,
    );
    const existing = this.stored[index];
    if (existing === undefined || !(await this.owns(props))) {
      return { outcome: 'notFound' };
    }
    if (existing.status === 'resolved') {
      return { outcome: 'alreadyResolved', comment: existing };
    }
    const comment: ArtifactCommentRecord = {
      ...existing,
      status: 'resolved',
      updatedAt: new Date(),
    };
    this.stored[index] = comment;
    return { outcome: 'resolved', comment };
  }

  async undelivered(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]> {
    const waiting: ArtifactCommentDelivery[] = [];
    for (const comment of this.stored) {
      const artifact = await this.artifacts.find({
        artifactId: comment.artifactId,
      });
      if (
        artifact?.principalId === props.principalId &&
        comment.deliveredAt === null
      ) {
        waiting.push({
          comment,
          sessionId: artifact.sessionId,
          questionId: this.artifacts.links.openQuestionOf(artifact.id),
        });
      }
    }
    return waiting
      .sort(
        (left, right) =>
          left.comment.createdAt.getTime() -
            right.comment.createdAt.getTime() ||
          left.comment.id.localeCompare(right.comment.id),
      )
      .slice(0, props.limit);
  }

  async markDelivered(props: {
    principalId: string;
    commentIds: string[];
  }): Promise<string[]> {
    const waiting = await this.undelivered({
      principalId: props.principalId,
      limit: this.stored.length,
    });
    const delivered = waiting
      .map(({ comment }) => comment)
      .filter((comment) => props.commentIds.includes(comment.id));
    const now = new Date();
    this.stored = this.stored.map((comment) =>
      delivered.some(({ id }) => id === comment.id)
        ? { ...comment, deliveredAt: now }
        : comment,
    );
    return delivered.map(({ id }) => id);
  }

  async openCounts(props: {
    artifactIds: string[];
  }): Promise<Map<string, number>> {
    return new Map(
      props.artifactIds.map((id) => [
        id,
        this.stored.filter(
          (comment) => comment.artifactId === id && comment.status === 'open',
        ).length,
      ]),
    );
  }

  private async owns(props: {
    ownerUserId: string;
    artifactId: string;
  }): Promise<boolean> {
    return (await this.ownerOf(props))?.userId === props.ownerUserId;
  }

  private async ownerOf(props: {
    artifactId: string;
  }): Promise<{ userId: string; name: string } | undefined> {
    const artifact = await this.artifacts.find({
      artifactId: props.artifactId,
    });
    return artifact === null ? undefined : this.owners[artifact.principalId];
  }
}
