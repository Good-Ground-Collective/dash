import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { ChatKeyPress } from '#lib/tasks/chat/chat-enter-key.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';
import type { SlashCommand } from '#lib/tasks/chat/composer/slash-commands.ts';
import { SlashMenuSvelte } from '#lib/tasks/chat/composer/slash-menu.svelte.ts';

/** @vitest-environment jsdom */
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

/** What most menus here list. */
const commands = [
  ChatCommands.of('compact'),
  ChatCommands.of('commit', { argumentHint: '[message]' }),
  ChatCommands.of('config'),
];

class Menus {
  /** A menu over the usual commands, following `text` with the cursor at its end unless told. */
  static typing(text: string, cursor = text.length): SlashMenuSvelte {
    return Menus.over(commands, text, cursor);
  }

  /** A menu over `listed`, following `text` with the cursor at its end unless told otherwise. */
  static over(
    listed: readonly SlashCommand[],
    text: string,
    cursor = text.length,
  ): SlashMenuSvelte {
    const menu = new SlashMenuSvelte({ commands: () => listed });
    menu.follow({ text, cursor });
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
  it.each<[string, string, string, string]>([
    ['inserts the highlighted row on Tab', '/co', 'Tab', '/compact '],
    ['inserts the highlighted row on Enter', '/co', 'Enter', '/compact '],
    ['inserts a whole command on Tab', '/compact', 'Tab', '/compact '],
    ['inserts on Enter before an argument', '/commit', 'Enter', '/commit '],
  ])('%s', (_title, text, key, wanted) => {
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

describe('SlashMenuSvelte.highlighted on a command typed in full', () => {
  it.each<[string, SlashCommand[]]>([
    ['starts on an alias below the first row', clearing],
    [
      'starts on an alias though the command matched by its name',
      [
        ChatCommands.of('newsletter'),
        ChatCommands.of('renew', { aliases: ['new'] }),
      ],
    ],
    [
      'starts on the name in that case, over an alias and another case',
      [
        ChatCommands.of('New'),
        ChatCommands.of('new', { argumentHint: '[what]' }),
        ChatCommands.of('renew', { aliases: ['new'] }),
      ],
    ],
  ])('%s', (_title, listed) => {
    expect(Menus.over(listed, '/new').highlighted).toBe(1);
  });

  it('returns to it when the chosen command is no longer listed', () => {
    let listed = clearing;
    const menu = new SlashMenuSvelte({ commands: () => listed });
    menu.follow({ text: '/new', cursor: 4 });
    menu.press(Presses.of('ArrowDown'));

    listed = [ChatCommands.of('news'), ...clearing.slice(1)];

    expect(menu.highlighted).toBe(1);
  });

  it('keeps the rows in their order', () => {
    const names = Menus.over(clearing, '/new').matches.map(
      ({ command }) => command.name,
    );

    expect(names).toEqual(['newsletter', 'clear']);
  });
});

describe('SlashMenuSvelte.press Enter on a whole command', () => {
  it.each<[string, SlashCommand[], string, string[]]>([
    ['sends a name left highlighted', reviews, '/review', []],
    ['sends a name come back to', reviews, '/review', ['ArrowDown', 'ArrowUp']],
    ['sends an alias below the first row', clearing, '/new', []],
    ['sends an alias come back to', clearing, '/new', ['ArrowDown', 'ArrowUp']],
  ])('%s', (_title, listed, text, keys) => {
    const menu = Menus.over(listed, text);
    for (const key of keys) menu.press(Presses.of(key));

    expect(menu.press(Presses.of('Enter'))).toBeNull();
  });
});

describe('SlashMenuSvelte.press Enter past a whole command', () => {
  const taking = { argumentHint: '[what]' };

  it.each<[string, SlashCommand[], string, string[], string]>([
    [
      'inserts the row moved to from a name',
      reviews,
      '/review',
      ['ArrowDown'],
      '/security-review ',
    ],
    [
      'inserts the row moved down to from an alias',
      clearing,
      '/new',
      ['ArrowDown'],
      '/newsletter ',
    ],
    [
      'inserts the row moved up to from an alias',
      clearing,
      '/new',
      ['ArrowUp'],
      '/newsletter ',
    ],
    [
      'inserts a name that takes an argument',
      [ChatCommands.of('review-pr'), ChatCommands.of('review', taking)],
      '/review',
      [],
      '/review ',
    ],
    [
      'inserts the command of an alias that takes an argument',
      [
        ChatCommands.of('newsletter'),
        ChatCommands.of('clear', { aliases: ['new'], ...taking }),
      ],
      '/new',
      [],
      '/clear ',
    ],
  ])('%s', (_title, listed, text, keys, wanted) => {
    const menu = Menus.over(listed, text);
    for (const key of keys) menu.press(Presses.of(key));

    expect(menu.press(Presses.of('Enter'))).toEqual({
      kind: 'inserted',
      draft: { text: wanted, cursor: wanted.length },
    });
  });
});

describe('SlashMenuSvelte.press with a name reported twice', () => {
  it('visits every listed row going down', () => {
    const menu = Menus.over(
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
    ['leaves Enter with key code 229', 'Enter', { keyCode: 229 }],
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
