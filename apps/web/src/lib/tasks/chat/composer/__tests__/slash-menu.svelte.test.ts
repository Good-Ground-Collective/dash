import { describe, expect, it } from 'vitest';
import type { ChatKeyPress } from '#lib/tasks/chat/chat-enter-key.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';
import type { SlashCommand } from '#lib/tasks/chat/composer/slash-commands.ts';
import { SlashMenuSvelte } from '#lib/tasks/chat/composer/slash-menu.svelte.ts';

const commands = [
  ChatCommands.of('compact'),
  ChatCommands.of('commit', { argumentHint: '[message]' }),
  ChatCommands.of('config'),
];

class Presses {
  static of(key: string, held: Partial<ChatKeyPress> = {}): ChatKeyPress {
    return {
      key,
      isComposing: false,
      keyCode: 0,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      ...held,
    };
  }
}

class Menus {
  /** A menu following `text`, with the cursor at its end unless told otherwise. */
  static typing(text: string, cursor = text.length): SlashMenuSvelte {
    const menu = new SlashMenuSvelte({ commands: () => commands });
    menu.follow({ text, cursor });
    return menu;
  }
}

describe('SlashMenuSvelte.open', () => {
  it.each([
    { title: 'opens on a lone slash', text: '/', cursor: 1, wanted: true },
    {
      title: 'opens with the cursor inside the first word',
      text: '/com now',
      cursor: 2,
      wanted: true,
    },
    {
      title: 'stays closed with the cursor before the slash',
      text: '/com',
      cursor: 0,
      wanted: false,
    },
    {
      title: 'stays closed with the cursor after a space',
      text: '/com ',
      cursor: 5,
      wanted: false,
    },
    {
      title: 'stays closed with the cursor on a later line',
      text: '/com\nmore',
      cursor: 7,
      wanted: false,
    },
    {
      title: 'stays closed when the slash is not first',
      text: ' /com',
      cursor: 5,
      wanted: false,
    },
    {
      title: 'stays closed for a message with no slash',
      text: 'com',
      cursor: 3,
      wanted: false,
    },
    {
      title: 'stays closed when nothing matches',
      text: '/zzz',
      cursor: 4,
      wanted: false,
    },
  ])('$title', ({ text, cursor, wanted }) => {
    expect(Menus.typing(text, cursor).open).toBe(wanted);
  });

  it('opens once the commands arrive', () => {
    let reported: readonly SlashCommand[] = [];
    const menu = new SlashMenuSvelte({ commands: () => reported });
    menu.follow({ text: '/com', cursor: 4 });
    expect(menu.open).toBe(false);

    reported = commands;

    expect(menu.open).toBe(true);
  });
});

describe('SlashMenuSvelte.press', () => {
  it.each([
    { title: 'moves down a row', keys: ['ArrowDown'], wanted: 1 },
    {
      title: 'moves back up a row',
      keys: ['ArrowDown', 'ArrowDown', 'ArrowUp'],
      wanted: 1,
    },
    { title: 'goes from the top to the bottom', keys: ['ArrowUp'], wanted: 2 },
    {
      title: 'goes from the bottom to the top',
      keys: ['ArrowUp', 'ArrowDown'],
      wanted: 0,
    },
  ])('$title', ({ keys, wanted }) => {
    const menu = Menus.typing('/co');

    const taken = keys.map((key) => menu.press(Presses.of(key)));

    expect(taken).toEqual(keys.map(() => ({ kind: 'moved' })));
    expect(menu.highlighted).toBe(wanted);
  });

  it('keeps the highlight on its command when the commands change', () => {
    let reported: readonly SlashCommand[] = commands;
    const menu = new SlashMenuSvelte({ commands: () => reported });
    menu.follow({ text: '/co', cursor: 3 });
    menu.press(Presses.of('ArrowDown'));

    reported = [ChatCommands.of('cost'), ...commands];

    expect(menu.highlighted).toBe(2);
  });

  it('highlights the first row again when the text changes', () => {
    const menu = Menus.typing('/co');
    menu.press(Presses.of('ArrowDown'));

    menu.follow({ text: '/com', cursor: 4 });

    expect(menu.highlighted).toBe(0);
  });
});

describe('SlashMenuSvelte.press inserting', () => {
  it.each([
    {
      title: 'inserts the highlighted command on Tab',
      text: '/co',
      key: 'Tab',
      wanted: '/compact ',
    },
    {
      title: 'inserts the highlighted command on Enter',
      text: '/co',
      key: 'Enter',
      wanted: '/compact ',
    },
    {
      title: 'inserts on Tab though the first word is a whole command',
      text: '/compact',
      key: 'Tab',
      wanted: '/compact ',
    },
    {
      title: 'inserts on Enter a whole command that takes an argument',
      text: '/commit',
      key: 'Enter',
      wanted: '/commit ',
    },
  ])('$title', ({ text, key, wanted }) => {
    const menu = Menus.typing(text);

    expect(menu.press(Presses.of(key))).toEqual({
      kind: 'inserted',
      draft: { text: wanted, cursor: wanted.length },
    });
    expect(menu.open).toBe(false);
  });

  it.each([
    {
      title: 'keeps what follows the first word',
      text: '/co the rest',
      wanted: '/compact the rest',
    },
    {
      title: 'keeps a following line',
      text: '/co\nthe rest',
      wanted: '/compact \nthe rest',
    },
  ])('$title', ({ text, wanted }) => {
    const menu = Menus.typing(text, 3);

    expect(menu.press(Presses.of('Tab'))).toEqual({
      kind: 'inserted',
      draft: { text: wanted, cursor: '/compact '.length },
    });
  });
});

describe('SlashMenuSvelte.press on a closed or finished list', () => {
  it('leaves Enter to the box on a whole command that takes no argument', () => {
    const menu = Menus.typing('/compact');

    expect(menu.press(Presses.of('Enter'))).toBeNull();
  });

  it('stays closed after Escape until the text changes', () => {
    const menu = Menus.typing('/co');

    expect(menu.press(Presses.of('Escape'))).toEqual({ kind: 'dismissed' });
    menu.follow({ text: '/co', cursor: 2 });
    expect(menu.open).toBe(false);
    expect(menu.press(Presses.of('Enter'))).toBeNull();

    menu.follow({ text: '/com', cursor: 4 });
    expect(menu.open).toBe(true);
  });
});

describe('SlashMenuSvelte.press leaving a press to the box', () => {
  it.each([
    { title: 'leaves Shift+Enter', key: 'Enter', held: { shiftKey: true } },
    { title: 'leaves Ctrl+Enter', key: 'Enter', held: { ctrlKey: true } },
    { title: 'leaves Cmd+Enter', key: 'Enter', held: { metaKey: true } },
    { title: 'leaves Alt+Enter', key: 'Enter', held: { altKey: true } },
    { title: 'leaves Shift+Tab', key: 'Tab', held: { shiftKey: true } },
    {
      title: 'leaves Enter while a word is composed',
      key: 'Enter',
      held: { isComposing: true },
    },
    {
      title: 'leaves the Enter marked only with key code 229',
      key: 'Enter',
      held: { keyCode: 229 },
    },
    {
      title: 'leaves Tab while a word is composed',
      key: 'Tab',
      held: { isComposing: true },
    },
    {
      title: 'leaves Down while a word is composed',
      key: 'ArrowDown',
      held: { isComposing: true },
    },
    {
      title: 'leaves Up while a word is composed',
      key: 'ArrowUp',
      held: { isComposing: true },
    },
    {
      title: 'leaves Escape while a word is composed',
      key: 'Escape',
      held: { isComposing: true },
    },
    { title: 'leaves a letter', key: 'a', held: {} },
  ])('$title to the box', ({ key, held }) => {
    const menu = Menus.typing('/co');

    expect(menu.press(Presses.of(key, held))).toBeNull();
    expect(menu.highlighted).toBe(0);
  });

  it.each(['Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'Escape'])(
    'leaves %s to the box when nothing matches',
    (key) => {
      expect(Menus.typing('/zzz').press(Presses.of(key))).toBeNull();
    },
  );
});
