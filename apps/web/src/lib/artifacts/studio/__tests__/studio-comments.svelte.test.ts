import { describe, expect, it, vi } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
import type {
  LiveEventStream,
  LiveOpen,
  LiveSubscription,
} from '#lib/live/live-event-stream.ts';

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
const other = Samples.comment('f0000000-0000-4000-8000-000000000003');

/** A stream the test opens and publishes on by hand. */
class HandStream implements LiveEventStream {
  private readonly opens: ((opened: LiveOpen) => void)[] = [];
  /** Each subscriber, told which artifact's comments changed. */
  private readonly events: ((changedId: string) => void)[] = [];

  subscribe<T>(subscription: LiveSubscription<T>): () => void {
    if (subscription.onOpen !== undefined) this.opens.push(subscription.onOpen);
    this.events.push((changedId) =>
      subscription.onEvent(
        subscription.definition.schema.parse({ artifactId: changedId }),
      ),
    );
    return () => undefined;
  }

  open(reconnected: boolean): void {
    for (const opened of this.opens) opened({ reconnected });
  }

  changed(changedId: string): void {
    for (const event of this.events) event(changedId);
  }
}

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

describe('StudioCommentsSvelte following the live stream', () => {
  it('reads the comments when the stream first opens, catching a change made before it subscribed', async () => {
    const backend = new Backend();
    backend.listed = [first, second];
    const stream = new HandStream();
    const comments = commentsOf(backend, [first]);

    comments.follow(stream);
    stream.open(false);
    await vi.waitFor(() => expect(comments.comments).toEqual([first, second]));
  });

  it('reads the comments again after a reconnect and on a change to its own artifacts only', async () => {
    const backend = new Backend();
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
    const backend = new Backend();
    const comments = commentsOf(backend, [first]);

    await comments.postNote({ artifactId, version: 3, body: 'A note' });
    backend.listed = [first, other];
    await comments.refresh();

    expect(comments.comments).toEqual([first, other]);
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
