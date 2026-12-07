import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type { ArtifactAnchor } from '#lib/artifacts/artifact-messages.ts';
import {
  first,
  second,
} from '#lib/artifacts/studio/__tests__/support/comment-samples.ts';

export class FakeCommentsBackend {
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
