import { describe, expect, it, vi } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type { ArtifactAnchor } from '#lib/artifacts/artifact-messages.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
import { FakeCommentsBackend } from '#lib/artifacts/studio/__tests__/support/comments-backend.ts';
import {
  artifactId,
  CommentSamples,
  first,
  other,
  second,
} from '#lib/artifacts/studio/__tests__/support/comment-samples.ts';
import { HandStream } from '#lib/artifacts/studio/__tests__/support/hand-stream.ts';

const { commentsOf } = CommentSamples;

describe('StudioCommentsSvelte', () => {
  it('starts with the comments the page loaded with, or none when they could not be read', () => {
    const backend = new FakeCommentsBackend();

    expect(commentsOf(backend, [first]).comments).toEqual([first]);
    expect(commentsOf(backend, null).comments).toBeNull();
  });

  it('follows only the artifacts of its question', () => {
    const comments = commentsOf(new FakeCommentsBackend(), []);

    expect(comments.follows(artifactId)).toBe(true);
    expect(comments.follows('d0000000-0000-4000-8000-0000000000ff')).toBe(
      false,
    );
  });

  it('reads the comments again on refresh, and keeps what it had when that fails', async () => {
    const backend = new FakeCommentsBackend();
    const comments = commentsOf(backend, []);

    await comments.refresh();
    expect(comments.comments).toEqual([first]);

    backend.failing = true;
    backend.listed = [];
    await comments.refresh();
    expect(comments.comments).toEqual([first]);
  });
});

describe('StudioCommentsSvelte following the live stream', () => {
  it('reads the comments when the stream first opens, catching a change made before it subscribed', async () => {
    const backend = new FakeCommentsBackend();
    backend.listed = [first, second];
    const stream = new HandStream();
    const comments = commentsOf(backend, [first]);

    comments.follow(stream);
    stream.open(false);
    await vi.waitFor(() => expect(comments.comments).toEqual([first, second]));
  });

  it('reads the comments again after a reconnect and on a change to its own artifacts only', async () => {
    const backend = new FakeCommentsBackend();
    const stream = new HandStream();
    const comments = commentsOf(backend, []);
    const list = vi.spyOn(backend.reads, 'list');

    comments.follow(stream);
    stream.open(true);
    stream.changed(artifactId);
    stream.changed('d0000000-0000-4000-8000-0000000000ff');

    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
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
      writes: new FakeCommentsBackend().writes,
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
    const backend = new FakeCommentsBackend();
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

describe('StudioCommentsSvelte reads during a post', () => {
  it('keeps a read that began while a note was posting, and lists the note beside it', async () => {
    let releasePost: (comment: ArtifactComment) => void = () => undefined;
    let releaseRead: (list: ArtifactComment[]) => void = () => undefined;
    const comments = new StudioCommentsSvelte({
      initial: [first],
      artifactIds: [artifactId],
      reads: {
        list: () =>
          new Promise<ArtifactComment[]>((resolve) => {
            releaseRead = resolve;
          }),
      },
      writes: {
        postNote: () =>
          new Promise<ArtifactComment>((resolve) => {
            releasePost = resolve;
          }),
        postPinned: () => Promise.reject(new Error('unused')),
        resolve: () => Promise.reject(new Error('unused')),
      },
    });

    const posting = comments.postNote({
      artifactId,
      version: 3,
      body: 'A note',
    });
    const reading = comments.refresh();
    releasePost(second);
    await posting;
    releaseRead([first, other]);
    await reading;

    expect(comments.comments).toEqual([first, other, second]);
  });

  it('lets a read that began after the note posted speak for it', async () => {
    const backend = new FakeCommentsBackend();
    const comments = commentsOf(backend, [first]);

    await comments.postNote({ artifactId, version: 3, body: 'A note' });
    backend.listed = [first, other];
    await comments.refresh();

    expect(comments.comments).toEqual([first, other]);
  });
});

describe('StudioCommentsSvelte posting', () => {
  it('posts a note on the version and lists it at once', async () => {
    const backend = new FakeCommentsBackend();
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
    const backend = new FakeCommentsBackend();
    backend.listed = [first, second];
    const comments = commentsOf(backend, [first]);

    await comments.refresh();
    await comments.postNote({ artifactId, version: 3, body: 'A note' });

    expect(comments.comments).toEqual([first, second]);
  });

  it('says so when a note is refused, and lists nothing', async () => {
    const backend = new FakeCommentsBackend();
    backend.failing = true;
    const comments = commentsOf(backend, [first]);

    const taken = await comments.postNote({
      artifactId,
      version: 3,
      body: 'A note',
    });

    expect(taken).toBe(false);
    expect(comments.noteFailed).toBe(true);
    expect(comments.commentFailed).toBe(false);
    expect(comments.comments).toEqual([first]);
  });
});

describe('StudioCommentsSvelte pinned comments and resolving', () => {
  const anchor: ArtifactAnchor = {
    selector: '#total',
    textSnippet: 'Total',
    box: { x: 1, y: 2, width: 3, height: 4 },
    viewportWidth: 420,
  };
  const pinned = { artifactId, version: 3, variantKey: 'A', body: 'Round it.' };

  it('posts a pinned comment and lists it with its anchor', async () => {
    const backend = new FakeCommentsBackend();
    const comments = commentsOf(backend, [first]);

    expect(await comments.postPinned({ ...pinned, anchor })).toBe(true);

    expect(backend.pinned).toHaveLength(1);
    expect(comments.comments?.at(-1)).toMatchObject({
      variantKey: 'A',
      anchor,
    });
  });

  it('says a pinned comment was refused and keeps the list', async () => {
    const backend = Object.assign(new FakeCommentsBackend(), { failing: true });
    const comments = commentsOf(backend, [first]);

    expect(await comments.postPinned({ ...pinned, anchor })).toBe(false);

    expect(comments.commentFailed).toBe(true);
    expect(comments.noteFailed).toBe(false);
    expect(comments.comments).toEqual([first]);
  });

  it('shows a comment resolved once Mission Control resolves it, and leaves it open when that fails', async () => {
    const comments = commentsOf(new FakeCommentsBackend(), [first]);
    const failing = commentsOf(
      Object.assign(new FakeCommentsBackend(), { failing: true }),
      [first],
    );

    expect(await comments.resolve({ artifactId, commentId: first.id })).toBe(
      true,
    );
    expect(await failing.resolve({ artifactId, commentId: first.id })).toBe(
      false,
    );

    expect(comments.comments?.[0]?.status).toBe('resolved');
    expect(failing.comments?.[0]?.status).toBe('open');
  });
});

describe('StudioCommentsSvelte resolving in flight', () => {
  it('keeps a resolved comment resolved when a read that began before the resolve returns it open', async () => {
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
      writes: new FakeCommentsBackend().writes,
    });

    const reading = comments.refresh();
    await comments.resolve({ artifactId, commentId: first.id });
    release([first]);
    await reading;

    expect(comments.comments?.[0]?.status).toBe('resolved');
  });
});

describe('StudioCommentsSvelte reads during a resolve', () => {
  it('keeps a comment resolved when a read that began during the resolve returns it open afterwards', async () => {
    let releaseRead: (list: ArtifactComment[]) => void = () => undefined;
    let releaseResolve: (comment: ArtifactComment) => void = () => undefined;
    const comments = new StudioCommentsSvelte({
      initial: [first],
      artifactIds: [artifactId],
      reads: {
        list: () =>
          new Promise<ArtifactComment[]>((resolve) => {
            releaseRead = resolve;
          }),
      },
      writes: {
        ...new FakeCommentsBackend().writes,
        resolve: () =>
          new Promise<ArtifactComment>((resolve) => {
            releaseResolve = resolve;
          }),
      },
    });

    const resolving = comments.resolve({ artifactId, commentId: first.id });
    const reading = comments.refresh();
    releaseResolve({ ...first, status: 'resolved' });
    await resolving;
    releaseRead([first]);
    await reading;

    expect(comments.comments?.[0]?.status).toBe('resolved');
  });

  it('tracks a resolve while it is in flight, refuses a second, and remembers a failure', async () => {
    let fail: (error: Error) => void = () => undefined;
    const comments = new StudioCommentsSvelte({
      initial: [first],
      artifactIds: [artifactId],
      reads: new FakeCommentsBackend().reads,
      writes: {
        ...new FakeCommentsBackend().writes,
        resolve: () =>
          new Promise<ArtifactComment>((_resolve, reject) => {
            fail = reject;
          }),
      },
    });
    const props = { artifactId, commentId: first.id };

    const sending = comments.resolve(props);
    expect(comments.resolving.has(first.id)).toBe(true);
    expect(await comments.resolve(props)).toBe(false);
    fail(new Error('down'));
    expect(await sending).toBe(false);

    expect(comments.resolving.has(first.id)).toBe(false);
    expect(comments.resolveFailed.has(first.id)).toBe(true);
  });
});
