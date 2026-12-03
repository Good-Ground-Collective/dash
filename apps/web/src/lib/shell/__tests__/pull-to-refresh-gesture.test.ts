import { describe, expect, it } from 'vitest';
import {
  PullToRefreshGesture,
  type PullAncestor,
  type PullStartContext,
} from '#lib/shell/pull-to-refresh-gesture.ts';

class Contexts {
  static atTop(
    ancestors: readonly Partial<PullAncestor>[] = [],
  ): PullStartContext {
    return {
      pageScrollTop: 0,
      overlayOpen: false,
      ancestors: ancestors.map((ancestor) => ({
        scrollTop: 0,
        scrollsHorizontally: false,
        isOverlay: false,
        claimsTouch: false,
        ...ancestor,
      })),
    };
  }
}

describe('PullToRefreshGesture', () => {
  it('refreshes when a pull from the top reaches the threshold', () => {
    const gesture = new PullToRefreshGesture();

    expect(gesture.begin({ y: 100, context: Contexts.atTop() })).toBe(true);
    gesture.move(169);
    expect(gesture.phase).toBe('pulling');
    gesture.move(170);
    expect(gesture.phase).toBe('armed');

    expect(gesture.end()).toBe('refresh');
    expect(gesture.phase).toBe('refreshing');
    expect(gesture.distance).toBe(70);
  });

  it('springs back from a pull shorter than the threshold', () => {
    const gesture = new PullToRefreshGesture();
    gesture.begin({ y: 100, context: Contexts.atTop() });
    gesture.move(150);

    expect(gesture.distance).toBe(50);
    expect(gesture.end()).toBe('cancel');
    expect(gesture.phase).toBe('idle');
    expect(gesture.distance).toBe(0);
  });

  it('disarms when the finger comes back under the threshold', () => {
    const gesture = new PullToRefreshGesture();
    gesture.begin({ y: 0, context: Contexts.atTop() });
    gesture.move(90);
    gesture.move(40);

    expect(gesture.end()).toBe('cancel');
  });

  it('hands an upward drag back to scrolling', () => {
    const gesture = new PullToRefreshGesture();
    gesture.begin({ y: 100, context: Contexts.atTop() });
    gesture.move(60);

    expect(gesture.phase).toBe('idle');
    expect(gesture.end()).toBe('cancel');
  });

  it('stops the indicator at the maximum pull but still refreshes', () => {
    const gesture = new PullToRefreshGesture({
      thresholdPx: 70,
      maxPullPx: 100,
    });
    gesture.begin({ y: 0, context: Contexts.atTop() });
    gesture.move(500);

    expect(gesture.distance).toBe(100);
    expect(gesture.progress).toBe(1);
    expect(gesture.end()).toBe('refresh');
  });
});

describe('PullToRefreshGesture where a pull may start', () => {
  it.each<[string, PullStartContext]>([
    ['the page is scrolled', { ...Contexts.atTop(), pageScrollTop: 1 }],
    ['an overlay is open', { ...Contexts.atTop(), overlayOpen: true }],
    ['an inner container is scrolled', Contexts.atTop([{}, { scrollTop: 12 }])],
    [
      'the touch is in a horizontal scroller',
      Contexts.atTop([{ scrollsHorizontally: true }]),
    ],
    ['the touch is inside an overlay', Contexts.atTop([{ isOverlay: true }])],
    [
      'the touch is on an element that handles its own touches',
      Contexts.atTop([{}, { claimsTouch: true }]),
    ],
  ])('does not start when %s', (_name, context) => {
    const gesture = new PullToRefreshGesture();

    expect(gesture.begin({ y: 0, context })).toBe(false);
    gesture.move(200);
    expect(gesture.end()).toBe('cancel');
    expect(gesture.phase).toBe('idle');
  });

  it('ignores new pulls while refreshing and settles back to idle', () => {
    const gesture = new PullToRefreshGesture();
    gesture.begin({ y: 0, context: Contexts.atTop() });
    gesture.move(80);
    gesture.end();

    expect(gesture.begin({ y: 0, context: Contexts.atTop() })).toBe(false);
    gesture.cancel();
    expect(gesture.phase).toBe('refreshing');

    gesture.settle();
    expect(gesture.phase).toBe('idle');
    expect(gesture.distance).toBe(0);
  });

  it('rejects a non-positive threshold', () => {
    expect(() => new PullToRefreshGesture({ thresholdPx: 0 })).toThrow();
  });
});
