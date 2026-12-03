import { describe, expect, it } from 'vitest';
import { SwipeGesture } from '#lib/review-queue/swipe-gesture.ts';

describe('SwipeGesture', () => {
  it('stays undecided inside the lock distance', () => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 100, y: 100 });
    gesture.move({ x: 108, y: 104 });

    expect(gesture.phase).toBe('undecided');
    expect(gesture.offset).toBe(0);
  });

  it('locks horizontal and the row follows the finger', () => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 100, y: 100 });
    gesture.move({ x: 112, y: 103 });

    expect(gesture.phase).toBe('horizontal');
    expect(gesture.offset).toBe(12);
    gesture.move({ x: 60, y: 140 });
    expect(gesture.phase).toBe('horizontal');
    expect(gesture.offset).toBe(-40);
  });

  it('locks vertical and never moves the row, whatever follows', () => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 100, y: 100 });
    gesture.move({ x: 104, y: 114 });
    gesture.move({ x: 300, y: 118 });

    expect(gesture.phase).toBe('vertical');
    expect(gesture.offset).toBe(0);
    expect(gesture.end()).toBe(false);
  });
});

describe('SwipeGesture releasing', () => {
  it.each([
    ['rightward', 81, true],
    ['rightward', 79, false],
    ['leftward', -81, true],
    ['leftward', -79, false],
  ])('a %s drag of %i px snoozes: %s', (_direction, dx, expected) => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 200, y: 100 });
    gesture.move({ x: 200 + dx, y: 101 });

    expect(gesture.end()).toBe(expected);
    expect(gesture.phase).toBe('idle');
    expect(gesture.offset).toBe(0);
  });

  it('stops the row at the maximum offset but still snoozes', () => {
    const gesture = new SwipeGesture({ maxOffset: 100 });
    gesture.begin({ x: 0, y: 0 });
    gesture.move({ x: 500, y: 0 });

    expect(gesture.offset).toBe(100);
    expect(gesture.end()).toBe(true);
  });

  it('does not snooze when the finger comes back under the threshold', () => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 0, y: 0 });
    gesture.move({ x: 120, y: 0 });
    gesture.move({ x: 30, y: 0 });

    expect(gesture.end()).toBe(false);
  });

  it('cancels, as a second finger would', () => {
    const gesture = new SwipeGesture();
    gesture.begin({ x: 0, y: 0 });
    gesture.move({ x: 120, y: 0 });
    gesture.cancel();

    expect(gesture.phase).toBe('idle');
    expect(gesture.offset).toBe(0);
    gesture.move({ x: 200, y: 0 });
    expect(gesture.offset).toBe(0);
    expect(gesture.end()).toBe(false);
  });

  it('locks the axis at a custom lock distance', () => {
    const gesture = new SwipeGesture({ lockDistance: 30 });
    gesture.begin({ x: 0, y: 0 });
    gesture.move({ x: 20, y: 0 });
    expect(gesture.phase).toBe('undecided');
    gesture.move({ x: 31, y: 0 });
    expect(gesture.phase).toBe('horizontal');
  });
});
