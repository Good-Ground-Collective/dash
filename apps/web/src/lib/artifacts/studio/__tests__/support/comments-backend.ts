import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type { ArtifactAnchor } from '#lib/artifacts/artifact-messages.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';

export const artifactId = 'd0000000-0000-4000-8000-000000000001';

export class Samples {
  static comment(id: string): ArtifactComment {
    return {
      id,
      artifactId,
      version: 3,
      variantKey: null,
      authorName: 'Ada',
      body: 'A note',
      anchor: null,
      number: 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
    };
  }

  static commentsOf(backend: Backend, initial: ArtifactComment[] | null) {
    return new StudioCommentsSvelte({
      initial,
      artifactIds: [artifactId],
      reads: backend.reads,
      writes: backend.writes,
    });
  }
}

export const first = Samples.comment('f0000000-0000-4000-8000-000000000001');
export const second = Samples.comment('f0000000-0000-4000-8000-000000000002');
export const other = Samples.comment('f0000000-0000-4000-8000-000000000003');

export class Backend {
  listed: ArtifactComment[] = [first];
  failing = false;
  readonly pinned: { variantKey: string; body: string }[] = [];
  readonly posted: { artifactId: string; version: number; body: string }[] = [];

  readonly reads = {
    list: async () => {
      if (this.failing) throw new Error('down');
      return this.listed;
    },
  };

  readonly writes = {
    postNote: async (props: {
      artifactId: string;
      version: number;
      body: string;
    }) => {
      if (this.failing) throw new Error('down');
      this.posted.push(props);
      return second;
    },
    postPinned: async (props: {
      artifactId: string;
      version: number;
      variantKey: string;
      body: string;
      anchor: ArtifactAnchor;
    }) => {
      if (this.failing) throw new Error('down');
      this.pinned.push(props);
      return { ...second, variantKey: props.variantKey, anchor: props.anchor };
    },
    resolve: async () => {
      if (this.failing) throw new Error('down');
      return { ...first, status: 'resolved' as const };
    },
  };
}
