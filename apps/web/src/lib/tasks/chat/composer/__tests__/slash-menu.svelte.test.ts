import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { ChatKeyPress } from '#lib/tasks/chat/chat-enter-key.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';
import type { SlashCommand } from '#lib/tasks/chat/composer/slash-commands.ts';
import { SlashMenuSvelte } from '#lib/tasks/chat/composer/slash-menu.svelte.ts';

/** What most menus here list. @vitest-environment jsdom, so that effects run. */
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

  /** A menu over other commands, following `text` with the cursor at its end. */
  static reporting(
    reported: readonly SlashCommand[],
    text: string,
  ): SlashMenuSvelte {
    const menu = new SlashMenuSvelte({ commands: () => reported });
    menu.follow({ text, cursor: text.length });
    return menu;
  }
}

describe('SlashMenuSvelte.open', () => {
  it.each<[string, string, number, boolean]>([
    ['opens on a lone slash', '/', 1, true],
    ['opens with the cursor inside the first word', '/com now', 2, true],
    ['stays closed with the cursor before the slash', '/com', 0, false],
    ['stays closed with the cursor after a space', '/com ', 5, false],
    ['stays closed with the cursor on a later line', '/com\nmore', 7, false],
    ['stays closed when the slash is not first', ' /com', 5, false],
    ['stays closed for a message with no slash', 'com', 3, false],
    ['stays closed when nothing matches', '/zzz', 4, false],
  ])('%s', (_title, text, cursor, wanted) => {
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
  it.each<[string, string[], number]>([
    ['moves down a row', ['ArrowDown'], 1],
    ['moves back up a row', ['ArrowDown', 'ArrowDown', 'ArrowUp'], 1],
    ['goes from the top to the bottom', ['ArrowUp'], 2],
    ['goes from the bottom to the top', ['ArrowUp', 'ArrowDown'], 0],
  ])('%s', (_title, keys, wanted) => {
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

  it.each<[string, string, string]>([
    ['keeps what follows the first word', '/co the rest', '/compact the rest'],
    ['keeps a following line', '/co\nthe rest', '/compact \nthe rest'],
  ])('%s', (_title, text, wanted) => {
    const menu = Menus.typing(text, 3);

    expect(menu.press(Presses.of('Tab'))).toEqual({
      kind: 'inserted',
      draft: { text: wanted, cursor: '/compact '.length },
    });
  });
});

const reviews = [ChatCommands.of('review'), ChatCommands.of('security-review')];
const clearing = [
  ChatCommands.of('newsletter'),
  ChatCommands.of('clear', { aliases: ['new'] }),
];

describe('SlashMenuSvelte.press Enter on a whole command', () => {
  it.each([
    {
      title: 'sends a whole name left highlighted',
      reported: reviews,
      text: '/review',
      keys: [],
    },
    {
      title: 'sends a whole name the highlight came back to',
      reported: reviews,
      text: '/review',
      keys: ['ArrowDown', 'ArrowUp'],
    },
    {
      title: 'sends a whole alias while another command is first and unmoved',
      reported: clearing,
      text: '/new',
      keys: [],
    },
    {
      title: 'sends a whole alias once the highlight moves to its command',
      reported: clearing,
      text: '/new',
      keys: ['ArrowDown'],
    },
  ])('$title', ({ reported, text, keys }) => {
    const menu = Menus.reporting(reported, text);
    for (const key of keys) menu.press(Presses.of(key));

    expect(menu.press(Presses.of('Enter'))).toBeNull();
  });
});

describe('SlashMenuSvelte.press Enter past a whole command', () => {
  it.each([
    {
      title: 'inserts the command moved to from a whole name',
      reported: reviews,
      text: '/review',
      keys: ['ArrowDown'],
      wanted: '/security-review ',
    },
    {
      title: 'inserts the other command moved back to from a whole alias',
      reported: clearing,
      text: '/new',
      keys: ['ArrowDown', 'ArrowUp'],
      wanted: '/newsletter ',
    },
    {
      title: 'inserts a name typed in full that takes an argument',
      reported: [
        ChatCommands.of('review-pr'),
        ChatCommands.of('review', { argumentHint: '[pr]' }),
      ],
      text: '/review',
      keys: [],
      wanted: '/review ',
    },
  ])('$title', ({ reported, text, keys, wanted }) => {
    const menu = Menus.reporting(reported, text);
    for (const key of keys) menu.press(Presses.of(key));

    expect(menu.press(Presses.of('Enter'))).toEqual({
      kind: 'inserted',
      draft: { text: wanted, cursor: wanted.length },
    });
  });
});

describe('SlashMenuSvelte.press with a name reported twice', () => {
  it('visits every listed row going down', () => {
    const menu = Menus.reporting(
      [
        ChatCommands.of('deploy'),
        ChatCommands.of('deploy'),
        ChatCommands.of('depend'),
      ],
      '/dep',
    );

    const visited = menu.matches.map(() => {
      const row = menu.highlighted;
      menu.press(Presses.of('ArrowDown'));
      return row;
    });

    expect(visited).toEqual([0, 1]);
  });
});

describe('SlashMenuSvelte.follow in an effect', () => {
  it("runs the effect once for each change of the caller's text", () => {
    const menu = new SlashMenuSvelte({ commands: () => commands });
    let text = $state('/co');
    const followed: string[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        followed.push(text);
        menu.follow({ text, cursor: text.length });
      });
    });
    flushSync();
    menu.press(Presses.of('ArrowDown'));
    menu.press(Presses.of('Escape'));
    flushSync();
    expect(menu.open).toBe(false);

    text = '/com';
    flushSync();
    stop();

    expect(followed).toEqual(['/co', '/com']);
    expect(menu.highlighted).toBe(0);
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
  it.each<[string, string, Partial<ChatKeyPress>]>([
    ['leaves Shift+Enter', 'Enter', { shiftKey: true }],
    ['leaves Ctrl+Enter', 'Enter', { ctrlKey: true }],
    ['leaves Cmd+Enter', 'Enter', { metaKey: true }],
    ['leaves Alt+Enter', 'Enter', { altKey: true }],
    ['leaves Shift+Tab', 'Tab', { shiftKey: true }],
    ['leaves Enter while a word is composed', 'Enter', { isComposing: true }],
    [
      'leaves the Enter marked only with key code 229',
      'Enter',
      { keyCode: 229 },
    ],
    ['leaves Tab while a word is composed', 'Tab', { isComposing: true }],
    [
      'leaves Down while a word is composed',
      'ArrowDown',
      { isComposing: true },
    ],
    ['leaves Up while a word is composed', 'ArrowUp', { isComposing: true }],
    ['leaves Escape while a word is composed', 'Escape', { isComposing: true }],
    ['leaves a letter', 'a', {}],
  ])('%s to the box', (_title, key, held) => {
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
