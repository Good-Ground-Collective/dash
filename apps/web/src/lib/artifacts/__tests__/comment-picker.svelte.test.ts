import { describe, expect, it } from 'vitest';
import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
import { FakeCommentsBackend } from '#lib/artifacts/studio/__tests__/support/comments-backend.ts';
import { artifactId } from '#lib/artifacts/studio/__tests__/support/comment-samples.ts';

const element = {
  variantKey: 'A',
  version: 3,
  anchor: {
    selector: '#total',
    textSnippet: 'Total',
    box: { x: 1, y: 2, width: 3, height: 4 },
    viewportWidth: 420,
  },
};

describe('CommentPickerSvelte picking', () => {
  it('takes a pick only while picker mode is on', () => {
    const commenting = new CommentPickerSvelte();

    commenting.pick(element);
    expect(commenting.pending).toBeNull();

    commenting.turnOn();
    commenting.pick(element);
    expect(commenting.pending).toEqual(element);
  });

  it('drops the pick on cancel but stays in picker mode', () => {
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    commenting.cancel();

    expect(commenting.pending).toBeNull();
    expect(commenting.pickerOn).toBe(true);
  });

  it('drops a pick on cancelPick only while it is still the pending one', () => {
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);
    const first = commenting.pending;
    if (first === null) throw new Error('expected a pick');

    commenting.cancel();
    const newer = { ...element, variantKey: 'B' };
    commenting.pick(newer);
    commenting.cancelPick(first);

    expect(commenting.pending).toEqual(newer);

    const current = commenting.pending;
    if (current === null) throw new Error('expected a pick');
    commenting.cancelPick(current);
    expect(commenting.pending).toBeNull();
  });

  it('toggles picker mode, and turning it off drops the pick', () => {
    const commenting = new CommentPickerSvelte();

    commenting.toggle();
    expect(commenting.pickerOn).toBe(true);
    commenting.pick(element);
    commenting.toggle();

    expect(commenting.pickerOn).toBe(false);
    expect(commenting.pending).toBeNull();
  });

  it('ends the composer on the first Escape and picker mode on the second', () => {
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    expect(commenting.escape()).toBe(true);
    expect(commenting.pending).toBeNull();
    expect(commenting.pickerOn).toBe(true);
    expect(commenting.active).toBe(true);

    expect(commenting.escape()).toBe(true);
    expect(commenting.pickerOn).toBe(false);
    expect(commenting.active).toBe(false);

    expect(commenting.escape()).toBe(false);
  });
});

describe('CommentPickerSvelte Escape from a frame', () => {
  it('ends picker mode and the composer together, as the frame has ended its own picker', () => {
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    expect(commenting.escapeFromFrame()).toBe(true);
    expect(commenting.pending).toBeNull();
    expect(commenting.pickerOn).toBe(false);

    expect(commenting.escapeFromFrame()).toBe(false);
  });
});

describe('CommentPickerSvelte pin reports', () => {
  it('lists the comments any frame could not attach, and forgets a frame that reloaded', () => {
    const commenting = new CommentPickerSvelte();

    commenting.report({
      variantKey: 'A',
      report: { attached: [1], detached: [2] },
    });
    commenting.report({
      variantKey: 'B',
      report: { attached: [], detached: [5] },
    });
    expect([...commenting.detached].toSorted()).toEqual([2, 5]);

    commenting.forget('A');
    expect([...commenting.detached]).toEqual([5]);
    commenting.forget('A');
    expect([...commenting.detached]).toEqual([5]);
  });

  it('replaces a frame’s earlier report with its new one', () => {
    const commenting = new CommentPickerSvelte();
    commenting.report({
      variantKey: 'A',
      report: { attached: [], detached: [2] },
    });

    commenting.report({
      variantKey: 'A',
      report: { attached: [2], detached: [] },
    });

    expect([...commenting.detached]).toEqual([]);
  });
});

describe('CommentPickerSvelte hidden frames', () => {
  it('stops counting a variant’s comments as detached once its frame is forgotten, as when it leaves the screen', () => {
    const commenting = new CommentPickerSvelte();
    commenting.report({
      variantKey: 'A',
      report: { attached: [], detached: [2] },
    });
    commenting.report({
      variantKey: 'B',
      report: { attached: [1], detached: [] },
    });

    commenting.forget('A');

    expect(commenting.detached.size).toBe(0);
  });
});

describe('CommentPickerSvelte focus', () => {
  it('records which side to scroll, and counts selecting the same one twice', () => {
    const commenting = new CommentPickerSvelte();

    commenting.focusThread(3);
    const first = commenting.focus;
    commenting.focusThread(3);
    const second = commenting.focus;
    commenting.focusPin(3);

    expect(first).toMatchObject({ target: 'thread', number: 3 });
    expect(second?.tick).toBeGreaterThan(first?.tick ?? 0);
    expect(commenting.focus).toMatchObject({ target: 'pin', number: 3 });
  });
});

class Stores {
  static on(writes: FakeCommentsBackend['writes']) {
    const backend = new FakeCommentsBackend();
    return new StudioCommentsSvelte({
      initial: [],
      artifactIds: [artifactId],
      reads: backend.reads,
      writes,
    });
  }

  static withHeldPost() {
    const rejecters: ((error: Error) => void)[] = [];
    const comments = Stores.on({
      ...new FakeCommentsBackend().writes,
      postPinned: () =>
        new Promise((_resolve, reject) => {
          rejecters.push(reject);
        }),
    });
    return {
      comments,
      fail: () => rejecters.forEach((reject) => reject(new Error('down'))),
    };
  }
}

describe('CommentPickerSvelte posting the pick', () => {
  it('drops the pick once the comment posts', async () => {
    const backend = new FakeCommentsBackend();
    const comments = Stores.on(backend.writes);
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    expect(
      await commenting.postPick({ comments, artifactId, body: 'Hi' }),
    ).toBe(true);

    expect(commenting.pending).toBeNull();
  });

  it('refuses with no pick', async () => {
    const comments = Stores.on(new FakeCommentsBackend().writes);

    expect(
      await new CommentPickerSvelte().postPick({
        comments,
        artifactId,
        body: 'Hi',
      }),
    ).toBe(false);
  });
});

describe('CommentPickerSvelte a post that fails', () => {
  it('keeps the failure while the failed pick is still the pending one', async () => {
    const { comments, fail } = Stores.withHeldPost();
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    const posting = commenting.postPick({ comments, artifactId, body: 'Hi' });
    fail();

    expect(await posting).toBe(false);
    expect(comments.commentFailed).toBe(true);
    expect(commenting.pending).toEqual(element);
  });

  it('shows no failure in the composer of a newer pick', async () => {
    const { comments, fail } = Stores.withHeldPost();
    const commenting = new CommentPickerSvelte();
    commenting.turnOn();
    commenting.pick(element);

    const posting = commenting.postPick({ comments, artifactId, body: 'Hi' });
    commenting.cancel();
    commenting.pick({
      ...element,
      anchor: { ...element.anchor, selector: '#b' },
    });
    fail();

    expect(await posting).toBe(false);
    expect(comments.commentFailed).toBe(false);
    expect(commenting.pending?.anchor.selector).toBe('#b');
  });
});
