import type { SDKControlInitializeResponse } from '@anthropic-ai/claude-agent-sdk/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ListedOptions } from '#src/run/services/session-options/__tests__/support/listed-options.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const listed = new ListedOptions();
const starts = new StartLines();

const oneTurn: ScriptStep[] = [
  { awaitMessage: true },
  { yield: fixtures.init({ terminalSlashCommands: ['doctor'] }) },
  { yield: fixtures.success({ result: 'one' }) },
  { awaitInputEnd: true },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

/** A run on a scripted session, whose lists `initialization` answers for. */
class ListingRun {
  readonly query: ScriptedQuery;
  readonly harness: TaskHarness;

  constructor(props: {
    initialization: () => Promise<SDKControlInitializeResponse>;
    steps?: ScriptStep[];
  }) {
    this.query = new ScriptedQuery({
      steps: props.steps ?? oneTurn,
      initialization: props.initialization,
    });
    this.harness = new TaskHarness({ query: this.query });
  }

  get sessionOptionsLines(): string[] {
    return this.harness.stdoutLines.filter((line) =>
      line.includes('"session.options"'),
    );
  }

  /** Runs the start line until its chat idles out. */
  async run(overrides: StartOverrides = {}): Promise<number> {
    this.harness.send(
      starts.text({ kind: 'chat', idleTimeoutMs: 60_000, ...overrides }),
    );
    const done = this.harness.run();
    await vi.advanceTimersByTimeAsync(60_000);
    return done;
  }

  static answeringAtOnce(): Promise<SDKControlInitializeResponse> {
    return Promise.resolve(listed.initialization(['greet', 'doctor', 'usage']));
  }
}

describe('AgentTaskRun session options', () => {
  it("prints a chat's models and commands after its session line", async () => {
    const run = new ListingRun({ initialization: ListingRun.answeringAtOnce });

    await run.run();

    expect(run.harness.lineTypes.slice(0, 4)).toEqual([
      'ready',
      'session',
      'session.options',
      'turn.end',
    ]);
    expect(run.sessionOptionsLines).toEqual([
      JSON.stringify({
        type: 'session.options',
        models: [{ id: 'sonnet', name: 'Sonnet', effortLevels: [] }],
        commands: ['greet', 'usage'].map((name) => ({
          name,
          description: name,
          argumentHint: '',
          aliases: [],
        })),
      }),
    ]);
  });

  it('prints the full new list when the commands change', async () => {
    const run = new ListingRun({
      initialization: ListingRun.answeringAtOnce,
      steps: [
        ...oneTurn.slice(0, 2),
        { yield: fixtures.commandsChanged([listed.command('fresh')]) },
        ...oneTurn.slice(2),
      ],
    });

    await run.run();

    expect(run.sessionOptionsLines).toHaveLength(2);
    expect(run.sessionOptionsLines[1]).toContain(
      '"commands":[{"name":"fresh","description":"fresh","argumentHint":"","aliases":[]}]',
    );
  });
});

describe('AgentTaskRun session options of other runs', () => {
  it('prints nothing of a restricted run before its restriction is confirmed', async () => {
    const run = new ListingRun({ initialization: ListingRun.answeringAtOnce });

    await run.run({
      protocol: 2,
      restriction: { disablePlugins: [], onlyMcpServers: {} },
    });

    expect(run.harness.lineTypes.slice(0, 4)).toEqual([
      'ready',
      'restriction.applied',
      'session',
      'session.options',
    ]);
  });

  it('asks a research run for no lists', async () => {
    const initialization = vi.fn(ListingRun.answeringAtOnce);
    const run = new ListingRun({
      initialization,
      steps: [
        { yield: fixtures.init({}) },
        { yield: fixtures.success({ result: 'ok' }) },
      ],
    });

    await run.run({ kind: 'research' });

    expect(initialization).not.toHaveBeenCalled();
    expect(run.sessionOptionsLines).toEqual([]);
  });
});

describe('AgentTaskRun session options that are slow or fail', () => {
  it('sends the first message and ends the run without an answer', async () => {
    const run = new ListingRun({
      initialization: () => new Promise(() => {}),
    });

    const code = await run.run();

    expect(code).toBe(0);
    expect(run.query.userMessages).toHaveLength(1);
    expect(run.harness.lineTypes.at(-1)).toBe('idle');
    expect(run.sessionOptionsLines).toEqual([]);
  });

  it('prints nothing for an answer that comes after the run ended', async () => {
    const answer = Promise.withResolvers<SDKControlInitializeResponse>();
    const run = new ListingRun({ initialization: () => answer.promise });
    await run.run();
    const printed = run.harness.stdoutLines;

    answer.resolve(listed.initialization(['greet']));
    await vi.advanceTimersByTimeAsync(0);

    expect(run.harness.stdoutLines).toEqual(printed);
  });

  it('reports a rejected request without failing the run', async () => {
    const run = new ListingRun({
      initialization: () => Promise.reject(new Error('refused')),
    });

    const code = await run.run();

    expect(code).toBe(0);
    expect(run.harness.stderrText).toContain(
      'Could not list the models and commands: Error: refused',
    );
    expect(run.sessionOptionsLines).toEqual([]);
  });
});
