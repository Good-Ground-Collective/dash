import { describe, expect, it } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';

class Samples {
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

const first = Samples.comment('f0000000-0000-4000-8000-000000000001');
const second = Samples.comment('f0000000-0000-4000-8000-000000000002');

class Backend {
  listed: ArtifactComment[] = [first];
  failing = false;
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
  };
}

const { commentsOf } = Samples;

describe('StudioCommentsSvelte', () => {
  it('starts with the comments the page loaded with, or none when they could not be read', () => {
    const backend = new Backend();

    expect(commentsOf(backend, [first]).comments).toEqual([first]);
    expect(commentsOf(backend, null).comments).toBeNull();
  });

  it('follows only the artifacts of its question', () => {
    const comments = commentsOf(new Backend(), []);

    expect(comments.follows(artifactId)).toBe(true);
    expect(comments.follows('d0000000-0000-4000-8000-0000000000ff')).toBe(
      false,
    );
  });

  it('reads the comments again on refresh, and keeps what it had when that fails', async () => {
    const backend = new Backend();
    const comments = commentsOf(backend, []);

    await comments.refresh();
    expect(comments.comments).toEqual([first]);

    backend.failing = true;
    backend.listed = [];
    await comments.refresh();
    expect(comments.comments).toEqual([first]);
  });
});

describe('StudioCommentsSvelte out-of-order reads', () => {
  it('keeps the newer list when an older read resolves after it', async () => {
    const releases: ((list: ArtifactComment[]) => void)[] = [];
    const comments = new StudioCommentsSvelte({
      initial: [],
      artifactIds: [artifactId],
      reads: {
        list: () =>
          new Promise<ArtifactComment[]>((resolve) => releases.push(resolve)),
      },
      writes: new Backend().writes,
    });

    const older = comments.refresh();
    const newer = comments.refresh();
    releases[1]?.([first, second]);
    await newer;
    releases[0]?.([first]);
    await older;

    expect(comments.comments).toEqual([first, second]);
  });

  it('keeps a posted note when a read that began before the post resolves after it', async () => {
    const backend = new Backend();
    let release: (list: ArtifactComment[]) => void = () => undefined;
    const comments = new StudioCommentsSvelte({
      initial: [first],
      artifactIds: [artifactId],
      reads: {
        list: () =>
          new Promise<ArtifactComment[]>((resolve) => {
            release = resolve;
          }),
      },
      writes: backend.writes,
    });

    const reading = comments.refresh();
    await comments.postNote({ artifactId, version: 3, body: 'A note' });
    release([first]);
    await reading;

    expect(comments.comments).toEqual([first, second]);
  });
});

describe('StudioCommentsSvelte posting', () => {
  it('posts a note on the version and lists it at once', async () => {
    const backend = new Backend();
    const comments = commentsOf(backend, [first]);

    const taken = await comments.postNote({
      artifactId,
      version: 3,
      body: 'A note',
    });

    expect(taken).toBe(true);
    expect(backend.posted).toEqual([
      { artifactId, version: 3, body: 'A note' },
    ]);
    expect(comments.comments).toEqual([first, second]);
    expect(comments.noteFailed).toBe(false);
    expect(comments.posting).toBe(false);
  });

  it('does not list a note twice when the live refresh got there first', async () => {
    const backend = new Backend();
    backend.listed = [first, second];
    const comments = commentsOf(backend, [first]);

    await comments.refresh();
    await comments.postNote({ artifactId, version: 3, body: 'A note' });

    expect(comments.comments).toEqual([first, second]);
  });

  it('says so when a note is refused, and lists nothing', async () => {
    const backend = new Backend();
    backend.failing = true;
    const comments = commentsOf(backend, [first]);

    const taken = await comments.postNote({
      artifactId,
      version: 3,
      body: 'A note',
    });

    expect(taken).toBe(false);
    expect(comments.noteFailed).toBe(true);
    expect(comments.comments).toEqual([first]);
  });
});
