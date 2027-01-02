import { describe, expect, it } from 'vitest';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';
import { SlashCommands } from '#lib/tasks/chat/composer/slash-commands.ts';

const commands = new SlashCommands({
  commands: [
    ChatCommands.of('security-review'),
    ChatCommands.of('review', { argumentHint: '[pr]' }),
    ChatCommands.of('clear', { aliases: ['reset', 'new'] }),
    ChatCommands.of('release-notes'),
  ],
});

describe('SlashCommands.matching', () => {
  it.each([
    {
      title: 'lists every command in order when nothing is typed',
      typed: '',
      wanted: ['security-review', 'review', 'clear', 'release-notes'],
    },
    {
      title: 'ranks names that start with the text above the other matches',
      typed: 're',
      wanted: ['review', 'release-notes', 'security-review', 'clear'],
    },
    {
      title: 'finds a command by an alias alone',
      typed: 'new',
      wanted: ['clear'],
    },
    {
      title: 'ignores the case of the typed text',
      typed: 'REV',
      wanted: ['review', 'security-review'],
    },
    {
      title: 'lists nothing for text no name or alias holds',
      typed: 'zzz',
      wanted: [],
    },
  ])('$title', ({ typed, wanted }) => {
    const names = commands.matching(typed).map(({ command }) => command.name);

    expect(names).toEqual(wanted);
  });

  it.each([
    {
      title: 'says where in a name the text is',
      typed: 'view',
      name: 'review',
      wanted: { in: 'name', start: 2, end: 6 },
    },
    {
      title: 'says which alias holds the text, and where',
      typed: 'set',
      name: 'clear',
      wanted: { in: 'alias', alias: 'reset', start: 2, end: 5 },
    },
    {
      title: 'points at the name when an alias holds the text too',
      typed: 'e',
      name: 'clear',
      wanted: { in: 'name', start: 2, end: 3 },
    },
  ])('$title', ({ typed, name, wanted }) => {
    const match = commands
      .matching(typed)
      .find(({ command }) => command.name === name);

    expect(match).toEqual({ command: match?.command, ...wanted });
  });
});

describe('SlashCommands.isWholeCommand', () => {
  it.each([
    { title: 'accepts a whole name', typed: 'clear', wanted: true },
    { title: 'accepts a whole alias', typed: 'reset', wanted: true },
    { title: 'rejects part of a name', typed: 'clea', wanted: false },
    { title: 'rejects a name in another case', typed: 'Clear', wanted: false },
    {
      title: 'rejects a command that takes an argument',
      typed: 'review',
      wanted: false,
    },
  ])('$title', ({ typed, wanted }) => {
    expect(commands.isWholeCommand(typed)).toBe(wanted);
  });
});
