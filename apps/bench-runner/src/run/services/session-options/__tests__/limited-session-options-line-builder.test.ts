import { describe, expect, it } from 'vitest';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { LimitedSessionOptionsLineBuilder } from '#src/run/services/session-options/limited-session-options-line-builder.ts';
import { ListedOptions } from '#src/run/services/session-options/__tests__/support/listed-options.ts';

const listed = new ListedOptions();
const limits = {
  modelLimit: runnerConfig.sessionOptionsModelLimit,
  commandLimit: runnerConfig.sessionOptionsCommandLimit,
  aliasLimit: runnerConfig.sessionOptionsAliasLimit,
  nameLimitBytes: runnerConfig.sessionOptionsNameLimitBytes,
  descriptionLimitBytes: runnerConfig.sessionOptionsDescriptionLimitBytes,
  argumentHintLimitBytes: runnerConfig.sessionOptionsArgumentHintLimitBytes,
  lineLimitBytes: runnerConfig.stdoutLineLimitBytes,
};
const builder = new LimitedSessionOptionsLineBuilder(limits);
const overLong = 'n'.repeat(limits.nameLimitBytes + 1);

/** Lists filling every limit with one character, and more commands than a line can hold. */
class WorstCase {
  lists(character: string) {
    const levels = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
    return {
      models: this.indexes(limits.modelLimit).map((index) =>
        listed.model({
          value: this.name(character, index),
          displayName: this.filled(character, limits.nameLimitBytes),
          resolvedModel: this.name(character, index),
          supportedEffortLevels: [...levels],
        }),
      ),
      commands: this.indexes(limits.commandLimit).map((index) =>
        listed.command(this.name(character, index), {
          description: this.filled(character, limits.descriptionLimitBytes),
          argumentHint: this.filled(character, limits.argumentHintLimitBytes),
          aliases: this.indexes(limits.aliasLimit).map((alias) =>
            this.name(character, alias),
          ),
        }),
      ),
      terminalCommands: [],
    };
  }

  private indexes(count: number): number[] {
    return Array.from({ length: count }, (_, index) => index);
  }

  private name(character: string, index: number): string {
    return `${String(index)}-${this.filled(character, limits.nameLimitBytes - 8)}`;
  }

  private filled(character: string, bytes: number): string {
    return character.repeat(Math.floor(bytes / Buffer.byteLength(character)));
  }
}

describe('LimitedSessionOptionsLineBuilder', () => {
  it('lists each model with its effort levels and each command', () => {
    const line = builder.build({
      models: [
        listed.model({
          resolvedModel: 'claude-sonnet-5-6',
          supportedEffortLevels: ['low', 'high', 'max'],
        }),
        listed.model({ value: 'haiku', displayName: 'Haiku' }),
      ],
      commands: [
        listed.command('greet', {
          description: 'Greets',
          argumentHint: '<who>',
          aliases: ['hi'],
        }),
        listed.command('usage'),
      ],
      terminalCommands: [],
    });

    expect(line).toEqual({
      type: 'session.options',
      models: [
        {
          id: 'sonnet',
          name: 'Sonnet',
          resolvedModel: 'claude-sonnet-5-6',
          effortLevels: ['low', 'high', 'max'],
        },
        { id: 'haiku', name: 'Haiku', effortLevels: [] },
      ],
      commands: [
        {
          name: 'greet',
          description: 'Greets',
          argumentHint: '<who>',
          aliases: ['hi'],
        },
        { name: 'usage', description: 'usage', argumentHint: '', aliases: [] },
      ],
    });
  });
});

describe('LimitedSessionOptionsLineBuilder entries', () => {
  it('drops an effort level the runner does not know', () => {
    const model = listed.model();
    Object.assign(model, { supportedEffortLevels: ['low', 'extreme'] });

    const line = builder.build({
      models: [model],
      commands: [],
      terminalCommands: [],
    });

    expect(line.models[0]?.effortLevels).toEqual(['low']);
  });

  it('leaves out terminal-only commands and repeats of a name', () => {
    const line = builder.build({
      models: [],
      commands: [
        listed.command('doctor'),
        listed.command('greet', { description: 'first' }),
        listed.command('greet', { description: 'second' }),
      ],
      terminalCommands: ['doctor'],
    });

    expect(line.commands.map(({ description }) => description)).toEqual([
      'first',
    ]);
  });
});

describe('LimitedSessionOptionsLineBuilder limits', () => {
  it('leaves out an entry whose name or id is empty or too long', () => {
    const line = builder.build({
      models: [
        listed.model({ value: '' }),
        listed.model({ value: overLong }),
        listed.model({ value: 'kept', resolvedModel: overLong }),
      ],
      commands: [
        listed.command(''),
        listed.command(overLong),
        listed.command('kept', { aliases: ['', overLong, 'k'] }),
      ],
      terminalCommands: [],
    });

    expect(line.models).toEqual([
      { id: 'kept', name: 'Sonnet', effortLevels: [] },
    ]);
    expect(line.commands.map(({ name, aliases }) => [name, aliases])).toEqual([
      ['kept', ['k']],
    ]);
  });

  it('shortens free text and display names by bytes, whole characters only', () => {
    const line = builder.build({
      models: [listed.model({ displayName: 'é'.repeat(200) })],
      commands: [
        listed.command('long', {
          description: '😀'.repeat(100),
          argumentHint: `a${'é'.repeat(100)}`,
        }),
      ],
      terminalCommands: [],
    });

    expect(line.models[0]?.name).toBe('é'.repeat(64));
    expect(line.commands[0]?.description).toBe('😀'.repeat(64));
    expect(line.commands[0]?.argumentHint).toBe(`a${'é'.repeat(63)}`);
  });

  it('lists no more models, commands and aliases than its limits', () => {
    const names = Array.from(
      { length: 600 },
      (_, index) => `c${String(index)}`,
    );

    const line = builder.build({
      models: names.map((value) => listed.model({ value })),
      commands: names.map((name) =>
        listed.command(name, { description: '', aliases: names.slice(0, 20) }),
      ),
      terminalCommands: [],
    });

    expect(line.models).toHaveLength(limits.modelLimit);
    expect(line.commands).toHaveLength(limits.commandLimit);
    expect(line.commands[0]?.aliases).toHaveLength(limits.aliasLimit);
  });
});

describe('LimitedSessionOptionsLineBuilder line size', () => {
  it.each([
    ['characters JSON escapes to six bytes', '\u0001'],
    ['quotes', '"'],
    ['emoji', '😀'],
  ])('keeps a worst-case line of %s under the limit', (_name, character) => {
    const lists = new WorstCase().lists(character);

    const line = builder.build(lists);

    const names = lists.commands.map(({ name }) => name);
    const kept = line.commands.map(({ name }) => name);
    const bytes = Buffer.byteLength(`${JSON.stringify(line)}\n`, 'utf8');
    const next = Buffer.byteLength(JSON.stringify(line.commands[0]), 'utf8');
    expect(bytes).toBeLessThanOrEqual(limits.lineLimitBytes);
    expect(bytes + next + 16).toBeGreaterThan(limits.lineLimitBytes);
    expect(line.models).toHaveLength(limits.modelLimit);
    expect(kept.length).toBeLessThan(names.length);
    expect(kept).toEqual(names.slice(0, kept.length));
  });

  it('fits a line of exactly the limit, newline included', () => {
    const lists = {
      models: [],
      commands: [listed.command('a'), listed.command('b')],
      terminalCommands: [],
    };
    const exact =
      Buffer.byteLength(JSON.stringify(builder.build(lists)), 'utf8') + 1;

    const bounded = (lineLimitBytes: number) =>
      new LimitedSessionOptionsLineBuilder({ ...limits, lineLimitBytes }).build(
        lists,
      ).commands;

    expect(bounded(exact)).toHaveLength(2);
    expect(bounded(exact - 1)).toHaveLength(1);
  });
});
