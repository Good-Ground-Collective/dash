import { PassThrough } from 'node:stream';

import { runnerConfig } from '#src/config/runner-config.ts';
import { ReadlineLineReader } from '#src/protocol/line-reader.ts';
import { StreamLineWriter } from '#src/protocol/line-writer.ts';
import { startLineSchema } from '#src/protocol/start-line.schema.ts';
import type { StartLine } from '#src/protocol/start-line.schema.ts';
import type { ClaudeVersion } from '#src/run/claude-version.ts';
import { AgentSdkMessages } from '#src/run/sdk-messages.ts';
import { ResearchTaskPrompt } from '#src/run/task-prompt.ts';
import { TaskResultBuilder } from '#src/run/task-result-builder.ts';
import { AgentTaskRun } from '#src/run/task-run.ts';
import { ScriptedQuery } from '#src/run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/__tests__/support/scripted-query.ts';

export const fixedNow = '2026-01-01T00:00:00.000Z';

export type StartOverrides = Partial<
  Record<
    keyof StartLine,
    string | number | StartLine['earlier'] | StartLine['links'] | undefined
  >
>;

/** Builds `start` lines as the daemon writes them. */
export class StartLines {
  /** A valid `start` line as JSON text; `overrides` replaces or adds fields. */
  text(overrides: StartOverrides = {}): string {
    return JSON.stringify({
      type: 'start',
      protocol: 1,
      taskId: 'task-1',
      question: 'How does the lease work?',
      earlier: [],
      cwd: '/work/task-1',
      links: {},
      deadline: '2026-01-01T00:30:00.000Z',
      timeLimitMs: 1_800_000,
      permissionTimeoutMs: 900_000,
      claudePath: '/usr/local/bin/claude',
      ...overrides,
    });
  }

  /** The same line parsed, for tests that need a typed start. */
  parsed(overrides: StartOverrides = {}): StartLine {
    return startLineSchema.parse(JSON.parse(this.text(overrides)));
  }
}

export interface HarnessRun {
  query: ScriptedQuery;
  harness: TaskHarness;
}

/** Runs `AgentTaskRun` against in-memory streams and a scripted query. */
export class TaskHarness {
  readonly stdin = new PassThrough();
  private readonly stdoutChunks: string[] = [];
  private readonly stderrChunks: string[] = [];
  private readonly taskRun: AgentTaskRun;

  constructor(props: { query: ScriptedQuery; claudeVersion?: ClaudeVersion }) {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    stdout.on('data', (chunk: Buffer) => {
      this.stdoutChunks.push(chunk.toString('utf8'));
    });
    stderr.on('data', (chunk: Buffer) => {
      this.stderrChunks.push(chunk.toString('utf8'));
    });
    this.taskRun = new AgentTaskRun({
      reader: new ReadlineLineReader({ input: this.stdin }),
      writer: new StreamLineWriter({ stdout, stderr }),
      query: props.query.query,
      claudeVersion: props.claudeVersion ?? {
        assertSupported: () => Promise.resolve(),
      },
      messages: new AgentSdkMessages(),
      prompts: new ResearchTaskPrompt(),
      results: new TaskResultBuilder({
        answerLimitBytes: runnerConfig.answerLimitBytes,
      }),
      runnerVersion: runnerConfig.runnerVersion,
      sdkVersion: runnerConfig.sdkVersion,
    });
  }

  get stdoutLines(): string[] {
    return this.stdoutChunks.join('').split('\n').filter(Boolean);
  }

  get stderrText(): string {
    return this.stderrChunks.join('');
  }

  run(): Promise<number> {
    return this.taskRun.run();
  }

  send(text: string): void {
    this.stdin.write(`${text}\n`);
  }

  /** Lets stream callbacks run, without moving the faked clock, until `count` stdout lines exist. */
  async untilLines(count: number): Promise<void> {
    for (
      let turn = 0;
      turn < 200 && this.stdoutLines.length < count;
      turn += 1
    ) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  }

  static create(steps: ScriptStep[]): HarnessRun {
    const query = new ScriptedQuery({ steps });
    return { query, harness: new TaskHarness({ query }) };
  }
}
