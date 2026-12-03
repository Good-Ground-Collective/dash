import { describe, expect, it } from 'vitest';
import { QueueKeys, type QueueKeyPress } from '#lib/review-queue/queue-keys.ts';

const plain: QueueKeyPress = {
  key: 'j',
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  defaultPrevented: false,
  targetIsEditable: false,
  overlayOpen: false,
  targetIsControl: false,
};

class Presses {
  static of(change: Partial<QueueKeyPress>): QueueKeyPress {
    return { ...plain, ...change };
  }
}

const press = Presses.of;

describe('QueueKeys.actionOf', () => {
  it.each([
    ['j', 'next'],
    ['k', 'previous'],
    ['Enter', 'open'],
    ['o', 'openGithub'],
    ['s', 'snooze'],
    ['J', 'next'],
  ])('maps %s to %s', (key, action) => {
    expect(QueueKeys.actionOf(press({ key }))).toBe(action);
  });

  it('leaves other keys alone', () => {
    expect(QueueKeys.actionOf(press({ key: 'x' }))).toBeNull();
    expect(QueueKeys.actionOf(press({ key: 'ArrowDown' }))).toBeNull();
  });

  it.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const)(
    'ignores a key held with %s',
    (modifier) => {
      expect(QueueKeys.actionOf(press({ [modifier]: true }))).toBeNull();
      expect(
        QueueKeys.actionOf(press({ key: 'Enter', [modifier]: true })),
      ).toBeNull();
    },
  );

  it('ignores keys typed into an editable target', () => {
    expect(QueueKeys.actionOf(press({ targetIsEditable: true }))).toBeNull();
  });

  it('ignores keys while an overlay is open', () => {
    expect(QueueKeys.actionOf(press({ overlayOpen: true }))).toBeNull();
  });

  it('ignores keys already handled', () => {
    expect(QueueKeys.actionOf(press({ defaultPrevented: true }))).toBeNull();
  });

  it('leaves Enter to a focused link or button but still moves with j', () => {
    expect(
      QueueKeys.actionOf(press({ key: 'Enter', targetIsControl: true })),
    ).toBeNull();
    expect(QueueKeys.actionOf(press({ targetIsControl: true }))).toBe('next');
  });
});
