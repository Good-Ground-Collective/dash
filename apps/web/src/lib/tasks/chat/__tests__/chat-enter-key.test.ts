import { describe, expect, it } from 'vitest';
import {
  ChatEnterKey,
  type ChatKeyPress,
} from '#lib/tasks/chat/chat-enter-key.ts';

const enter: ChatKeyPress = {
  key: 'Enter',
  isComposing: false,
  keyCode: 0,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
};

describe('ChatEnterKey.of', () => {
  it.each([
    { press: {}, wanted: 'send' },
    { press: { ctrlKey: true }, wanted: 'now' },
    { press: { metaKey: true }, wanted: 'now' },
    { press: { shiftKey: true }, wanted: null },
    { press: { altKey: true }, wanted: null },
    { press: { isComposing: true, ctrlKey: true }, wanted: null },
    { press: { keyCode: 229 }, wanted: null },
    { press: { keyCode: 229, ctrlKey: true }, wanted: null },
    { press: { keyCode: 229, metaKey: true }, wanted: null },
    { press: { key: 'a' }, wanted: null },
  ])('reads $press as $wanted', ({ press, wanted }) => {
    expect(ChatEnterKey.of({ ...enter, ...press })).toBe(wanted);
  });
});
