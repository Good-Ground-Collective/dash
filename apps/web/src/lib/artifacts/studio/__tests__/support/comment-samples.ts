import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
import type { FakeCommentsBackend } from '#lib/artifacts/studio/__tests__/support/comments-backend.ts';

export const artifactId = 'd0000000-0000-4000-8000-000000000001';

export class CommentSamples {
  static comment(id: string): ArtifactComment {
    return {
      id,
      artifactId,
      version: 3,
      variantKey: null,
      authorName: 'Ada',
      body: 'A note',
      anchor: null,
      textAnchor: null,
      number: 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
    };
  }

  static commentsOf(
    backend: FakeCommentsBackend,
    initial: ArtifactComment[] | null | undefined,
  ) {
    return new StudioCommentsSvelte({
      initial,
      artifactIds: [artifactId],
      reads: backend.reads,
      writes: backend.writes,
    });
  }
}

export const first = CommentSamples.comment(
  'f0000000-0000-4000-8000-000000000001',
);
export const second = CommentSamples.comment(
  'f0000000-0000-4000-8000-000000000002',
);
export const other = CommentSamples.comment(
  'f0000000-0000-4000-8000-000000000003',
);
