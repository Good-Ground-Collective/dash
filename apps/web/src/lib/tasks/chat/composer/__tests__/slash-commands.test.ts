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

describe('SlashCommands.matching a name typed in full', () => {
  const reviews = new SlashCommands({
    commands: [
      ChatCommands.of('review-pr'),
      ChatCommands.of('preview', { aliases: ['review'] }),
      ChatCommands.of('review-all'),
      ChatCommands.of('review', { argumentHint: '[pr]' }),
    ],
  });

  it.each([
    {
      title:
        'lists the command of that name first, and no exact alias above it',
      typed: 'review',
    },
    { title: 'does so whatever the case of the text', typed: 'Review' },
  ])('$title', ({ typed }) => {
    const names = reviews.matching(typed).map(({ command }) => command.name);

    expect(names).toEqual(['review', 'review-pr', 'review-all', 'preview']);
  });
});

describe('SlashCommands.matching a name whose lower case is longer', () => {
  it('gives positions in the name as reported', () => {
    const dotted = new SlashCommands({
      commands: [ChatCommands.of('\u0130ab-review')],
    });

    const [match] = dotted.matching('review');

    expect(match?.command.name.slice(match.start, match.end)).toBe('review');
  });
});

describe('SlashCommands with a name reported twice', () => {
  const twice = new SlashCommands({
    commands: [
      ChatCommands.of('deploy', { argumentHint: '[where]' }),
      ChatCommands.of('deploy', { aliases: ['ship'] }),
    ],
  });

  it('lists the first of that name alone', () => {
    const hints = twice
      .matching('deploy')
      .map(({ command }) => command.argumentHint);

    expect(hints).toEqual(['[where]']);
  });

  it("does not find it by the later one's alias", () => {
    expect(twice.matching('ship')).toEqual([]);
  });
});

describe('SlashCommands.isWhole', () => {
  const clear = ChatCommands.of('clear', { aliases: ['reset'] });
  const review = ChatCommands.of('review', { argumentHint: '[pr]' });

  it.each([
    { title: 'accepts a whole name', command: clear, typed: 'clear' },
    { title: 'accepts a whole alias', command: clear, typed: 'reset' },
  ])('$title', ({ command, typed }) => {
    expect(SlashCommands.isWhole(command, typed)).toBe(true);
  });

  it.each([
    { title: 'rejects part of a name', command: clear, typed: 'clea' },
    { title: 'rejects a name in another case', command: clear, typed: 'Clear' },
    {
      title: 'rejects a command that takes an argument',
      command: review,
      typed: 'review',
    },
  ])('$title', ({ command, typed }) => {
    expect(SlashCommands.isWhole(command, typed)).toBe(false);
  });
});
