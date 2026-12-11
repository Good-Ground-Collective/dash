import { describe, expect, it } from 'vitest';
import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
import { FakeCommentsBackend } from '#lib/artifacts/studio/__tests__/support/comments-backend.ts';
import { artifactId } from '#lib/artifacts/studio/__tests__/support/comment-samples.ts';

const passage = {
  variantKey: 'reading',
  version: 3,
  textAnchor: {
    quote: 'grouped layout',
    prefix: 'moves to the ',
    suffix: ' next week.',
    sourceLines: { start: 3, end: 3 },
  },
  box: { x: 10, y: 20, width: 100, height: 18 },
};

class Samples {
  static commentsOf(backend: FakeCommentsBackend): StudioCommentsSvelte {
    return new StudioCommentsSvelte({
      initial: [],
      artifactIds: [artifactId],
      reads: backend.reads,
      writes: backend.writes,
    });
  }
}

const { commentsOf } = Samples;

describe('PassageCommentSvelte selecting', () => {
  it('offers the passage a frame reports selected, and drops it when the frame says it is gone', () => {
    const passages = new PassageCommentSvelte();

    passages.select(passage);
    expect(passages.selection).toEqual(passage);
    expect(passages.active).toBe(true);

    passages.selectionClearedIn('other');
    expect(passages.selection).toEqual(passage);

    passages.selectionClearedIn('reading');
    expect(passages.selection).toBeNull();
    expect(passages.active).toBe(false);
  });

  it('starts the comment on the offered passage, which is then no longer on offer', () => {
    const passages = new PassageCommentSvelte();
    passages.select(passage);

    passages.begin();

    expect(passages.pending).toEqual(passage);
    expect(passages.selection).toBeNull();
  });

  it('does nothing to begin with no passage on offer', () => {
    const passages = new PassageCommentSvelte();

    passages.begin();

    expect(passages.pending).toBeNull();
  });

  it('leaves a new selection alone while a comment is being written', () => {
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();

    passages.select({ ...passage, version: 4 });

    expect(passages.selection).toBeNull();
    expect(passages.pending).toEqual(passage);
  });

  it('keeps the passage being written on when its frame lets go of its selection', () => {
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();

    passages.forget('reading');

    expect(passages.pending).toEqual(passage);
  });
});

describe('PassageCommentSvelte cancelling', () => {
  it('drops the offer and the comment and asks the frames to drop their selection', () => {
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();
    const before = passages.clearTick;

    passages.cancel();

    expect(passages.pending).toBeNull();
    expect(passages.clearTick).toBe(before + 1);
  });

  it('ends the form on Escape, and says whether there was anything to end', () => {
    const passages = new PassageCommentSvelte();

    expect(passages.escape()).toBe(false);

    passages.select(passage);
    expect(passages.escape()).toBe(true);
    expect(passages.selection).toBeNull();
  });
});

describe('PassageCommentSvelte posting a comment', () => {
  it('sends the pending passage with the version it was selected on, then closes the form', async () => {
    const backend = new FakeCommentsBackend();
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();

    const taken = await passages.postPending({
      comments: commentsOf(backend),
      artifactId,
      body: 'Say when.',
    });

    expect(taken).toBe(true);
    expect(backend.passages).toEqual([
      {
        artifactId,
        version: 3,
        variantKey: 'reading',
        body: 'Say when.',
        textAnchor: passage.textAnchor,
      },
    ]);
    expect(passages.pending).toBeNull();
  });

  it('keeps the form open when Mission Control refuses the comment', async () => {
    const backend = Object.assign(new FakeCommentsBackend(), { failing: true });
    const comments = commentsOf(backend);
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();

    const taken = await passages.postPending({
      comments,
      artifactId,
      body: 'Say when.',
    });

    expect(taken).toBe(false);
    expect(passages.pending).toEqual(passage);
    expect(comments.commentFailed).toBe(true);
  });
});

describe('PassageCommentSvelte posting while the form changes', () => {
  it('posts nothing with no passage being written on', async () => {
    const backend = new FakeCommentsBackend();

    const taken = await new PassageCommentSvelte().postPending({
      comments: commentsOf(backend),
      artifactId,
      body: 'Say when.',
    });

    expect(taken).toBe(false);
    expect(backend.passages).toEqual([]);
  });

  it('leaves a newer form alone when an older comment finishes posting', async () => {
    const backend = new FakeCommentsBackend();
    const passages = new PassageCommentSvelte();
    passages.select(passage);
    passages.begin();

    const posting = passages.postPending({
      comments: commentsOf(backend),
      artifactId,
      body: 'Say when.',
    });
    passages.cancel();
    passages.select({ ...passage, version: 4 });
    passages.begin();
    await posting;

    expect(passages.pending).toEqual({ ...passage, version: 4 });
  });
});

describe('PassageCommentSvelte what the frames report', () => {
  it('collects the numbers any frame could not attach, and forgets a frame that left', () => {
    const passages = new PassageCommentSvelte();

    passages.report({
      variantKey: 'reading',
      report: { attached: [1], detached: [2, 3] },
    });
    passages.report({
      variantKey: 'other',
      report: { attached: [], detached: [4] },
    });
    expect([...passages.detached].toSorted()).toEqual([2, 3, 4]);

    passages.forget('reading');
    expect([...passages.detached]).toEqual([4]);
  });

  it('replaces what a frame reported earlier', () => {
    const passages = new PassageCommentSvelte();
    passages.report({
      variantKey: 'reading',
      report: { attached: [], detached: [2] },
    });

    passages.report({
      variantKey: 'reading',
      report: { attached: [2], detached: [] },
    });

    expect([...passages.detached]).toEqual([]);
  });
});
