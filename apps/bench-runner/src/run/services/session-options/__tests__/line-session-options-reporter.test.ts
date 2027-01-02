import type { SDKControlInitializeResponse } from '@anthropic-ai/claude-agent-sdk/core';
import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';

import { RecordingLineWriter } from '#src/run/__tests__/support/recording-line-writer.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { LimitedSessionOptionsLineBuilder } from '#src/run/services/session-options/limited-session-options-line-builder.ts';
import { LineSessionOptionsReporter } from '#src/run/services/session-options/line-session-options-reporter.ts';
import { ListedOptions } from '#src/run/services/session-options/__tests__/support/listed-options.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';

const fixtures = new SdkFixtures();
const listed = new ListedOptions();

/** A reporter collecting from a session that answers only when the test says so. */
class Reporting {
  readonly writer = new RecordingLineWriter();
  readonly answer = Promise.withResolvers<SDKControlInitializeResponse>();
  readonly abort = new AbortController();
  readonly reporter = new LineSessionOptionsReporter({
    writer: this.writer,
    translator: new AgentSdkMessageTranslator(),
    builder: new LimitedSessionOptionsLineBuilder({
      modelLimit: 5,
      commandLimit: 5,
      aliasLimit: 5,
      nameLimitBytes: 64,
      descriptionLimitBytes: 64,
      argumentHintLimitBytes: 64,
      lineLimitBytes: 4096,
    }),
  });

  constructor() {
    const query = new ScriptedQuery({
      steps: [],
      initialization: () => this.answer.promise,
    });
    this.reporter.collect(
      query.query({ prompt: '', options: {} }),
      this.abort.signal,
    );
  }

  /** The command names of each line printed. */
  get printed(): string[][] {
    return this.writer.lines.map((line) =>
      line.type === 'session.options'
        ? line.commands.map(({ name }) => name)
        : [],
    );
  }

  async initialize(names: string[]): Promise<void> {
    this.answer.resolve(listed.initialization(names));
    await setImmediate();
  }

  async reject(error: Error): Promise<void> {
    this.answer.reject(error);
    await setImmediate();
  }

  init(terminalSlashCommands?: string[]): void {
    this.reporter.observe(
      fixtures.init(
        terminalSlashCommands === undefined ? {} : { terminalSlashCommands },
      ),
    );
  }

  change(names: string[]): void {
    this.reporter.observe(
      fixtures.commandsChanged(names.map((name) => listed.command(name))),
    );
  }
}

describe('LineSessionOptionsReporter', () => {
  it('prints once both the lists and an init have arrived, lists first', async () => {
    const reporting = new Reporting();

    await reporting.initialize(['greet', 'doctor']);
    expect(reporting.writer.lines).toEqual([]);
    reporting.init(['doctor']);

    expect(reporting.printed).toEqual([['greet']]);
  });

  it('prints once both have arrived, init first', async () => {
    const reporting = new Reporting();

    reporting.init(['doctor']);
    expect(reporting.writer.lines).toEqual([]);
    await reporting.initialize(['greet', 'doctor']);

    expect(reporting.printed).toEqual([['greet']]);
  });

  it('prints again for changed commands and other terminal-only ones, not for the same', async () => {
    const reporting = new Reporting();
    await reporting.initialize(['greet']);

    reporting.init();
    reporting.init();
    reporting.change(['greet', 'focus']);
    reporting.change(['greet', 'focus']);
    reporting.init(['focus']);

    expect(reporting.printed).toEqual([
      ['greet'],
      ['greet', 'focus'],
      ['greet'],
    ]);
  });

  it('keeps a change of commands that came before the lists', async () => {
    const reporting = new Reporting();

    reporting.change(['newer']);
    reporting.init();
    await reporting.initialize(['older']);

    expect(reporting.printed).toEqual([['newer']]);
  });
});

describe('LineSessionOptionsReporter once over', () => {
  it.each([
    ['closed', (reporting: Reporting) => reporting.reporter.close()],
    ['aborted', (reporting: Reporting) => reporting.abort.abort()],
  ])('prints and reports nothing when %s', async (_name, end) => {
    const answered = new Reporting();
    const rejected = new Reporting();
    answered.init();
    end(answered);
    end(rejected);

    await answered.initialize(['greet']);
    await rejected.reject(new Error('gone'));

    expect(answered.writer.lines).toEqual([]);
    expect(rejected.writer.diagnostics).toEqual([]);
  });

  it('reports a rejected request as a diagnostic', async () => {
    const reporting = new Reporting();

    await reporting.reject(new Error('refused'));

    expect(reporting.writer.diagnostics).toEqual([
      'Could not list the models and commands: Error: refused',
    ]);
  });

  it('says nothing of a request the session ended on', async () => {
    const reporting = new Reporting();

    await reporting.reject(
      Object.assign(new Error('Query closed before response received'), {
        transportError: 'query_closed',
      }),
    );

    expect(reporting.writer.diagnostics).toEqual([]);
  });
});
