import { describe, expect, it } from 'vitest';
import { PinnedArtifactCommentsSvelte } from '#lib/artifacts/artifact-comments.svelte.ts';

const element = {
  variantKey: 'A',
  anchor: {
    selector: '#total',
    textSnippet: 'Total',
    box: { x: 1, y: 2, width: 3, height: 4 },
    viewportWidth: 420,
  },
};

describe('PinnedArtifactCommentsSvelte picking', () => {
  it('takes a pick only while picker mode is on', () => {
    const commenting = new PinnedArtifactCommentsSvelte();

    commenting.pick(element);
    expect(commenting.pending).toBeNull();

    commenting.turnOn();
    commenting.pick(element);
    expect(commenting.pending).toEqual(element);
  });

  it('drops the pick on cancel but stays in picker mode', () => {
    const commenting = new PinnedArtifactCommentsSvelte();
    commenting.turnOn();
    commenting.pick(element);

    commenting.cancel();

    expect(commenting.pending).toBeNull();
    expect(commenting.pickerOn).toBe(true);
  });

  it('toggles picker mode, and turning it off drops the pick', () => {
    const commenting = new PinnedArtifactCommentsSvelte();

    commenting.toggle();
    expect(commenting.pickerOn).toBe(true);
    commenting.pick(element);
    commenting.toggle();

    expect(commenting.pickerOn).toBe(false);
    expect(commenting.pending).toBeNull();
  });

  it('ends the composer on the first Escape and picker mode on the second', () => {
    const commenting = new PinnedArtifactCommentsSvelte();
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

describe('PinnedArtifactCommentsSvelte pin reports', () => {
  it('lists the comments any frame could not attach, and forgets a frame that reloaded', () => {
    const commenting = new PinnedArtifactCommentsSvelte();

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
    const commenting = new PinnedArtifactCommentsSvelte();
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

describe('PinnedArtifactCommentsSvelte focus', () => {
  it('records which side to scroll, and counts selecting the same one twice', () => {
    const commenting = new PinnedArtifactCommentsSvelte();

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
