import { PassThrough } from 'node:stream';

import { ReadlineLineReader } from '#src/protocol/services/line-reader/readline-line-reader.ts';
import { StreamLineWriter } from '#src/protocol/services/line-writer/stream-line-writer.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import type { ClaudeVersionCheck } from '#src/run/services/claude-version-check/claude-version-check.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { ResearchTaskPrompt } from '#src/run/services/task-prompt/research-task-prompt.ts';
import { SdkTaskResultBuilder } from '#src/run/services/task-result-builder/sdk-task-result-builder.ts';
import { AgentTaskRun } from '#src/run/services/task-run/agent-task-run.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';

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

  constructor(props: {
    query: ScriptedQuery;
    versionCheck?: ClaudeVersionCheck;
  }) {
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
      versionCheck: props.versionCheck ?? {
        assertSupported: () => Promise.resolve(),
      },
      translator: new AgentSdkMessageTranslator(),
      taskPrompt: new ResearchTaskPrompt(),
      resultBuilder: new SdkTaskResultBuilder({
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
