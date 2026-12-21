import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { LineReader } from '#src/protocol/line-reader.ts';
import type { LineWriter } from '#src/protocol/line-writer.ts';
import { cancelLineSchema } from '#src/protocol/cancel-line.schema.ts';
import { ZodJsonLineParser } from '#src/protocol/json-line-parser.ts';
import { startLineSchema } from '#src/protocol/start-line.schema.ts';
import type { StartLine } from '#src/protocol/start-line.schema.ts';
import type { ClaudeVersion } from '#src/run/claude-version.ts';
import { ClaudeVersionTooOldError } from '#src/run/run-errors.ts';
import { RunAbort } from '#src/run/run-abort.ts';
import type { SdkMessages } from '#src/run/sdk-messages.ts';
import type { TaskPrompt } from '#src/run/task-prompt.ts';
import type { TaskResultBuilder } from '#src/run/task-result-builder.ts';
import type { SessionFacts, WorkOutcome } from '#src/run/work-outcome.ts';

/** The SDK's `query()`, reduced to what the runner calls. */
export type AgentQuery = (params: {
  prompt: string;
  options: Options;
}) => AsyncIterable<SDKMessage>;

export const exitCodes = {
  done: 0,
  failed: 1,
  badInput: 2,
  stopped: 3,
} as const;

export interface TaskRun {
  /** Runs one task from its `start` line to its `result` line and returns the exit code. */
  run(): Promise<number>;
}

export interface AgentTaskRunProps {
  reader: LineReader;
  writer: LineWriter;
  query: AgentQuery;
  claudeVersion: ClaudeVersion;
  messages: SdkMessages;
  prompts: TaskPrompt;
  results: TaskResultBuilder;
  runnerVersion: string;
  sdkVersion: string;
}

export class AgentTaskRun implements TaskRun {
  private readonly props: AgentTaskRunProps;
  private readonly parser = new ZodJsonLineParser();

  constructor(props: AgentTaskRunProps) {
    this.props = props;
  }

  async run(): Promise<number> {
    const start = await this.readStart();
    if (start === null) {
      return exitCodes.badInput;
    }
    const { writer } = this.props;
    writer.write({
      type: 'ready',
      protocol: 1,
      runnerVersion: this.props.runnerVersion,
      sdkVersion: this.props.sdkVersion,
    });
    const abort = new RunAbort();
    abort.startTimer(this.timeAllowed(start));
    void this.listenForCancel(abort);
    const startedAt = Date.now();
    const facts: SessionFacts = { sessionId: undefined, pluginErrors: [] };
    const outcome = await this.work(start, abort, facts);
    abort.stop();
    const result = this.props.results.build({
      outcome,
      facts,
      elapsedMs: Date.now() - startedAt,
    });
    writer.write(result);
    this.props.reader.close();
    return this.exitCode(result.outcome);
  }

  private async readStart(): Promise<StartLine | null> {
    const { reader, writer } = this.props;
    const line = await reader.next();
    if (line === null) {
      writer.diagnostic('No start line on stdin');
      return null;
    }
    const parsed = this.parser.parse(startLineSchema, line);
    if (!parsed.success) {
      writer.diagnostic(`Invalid start line: ${parsed.reason}`);
      return null;
    }
    return parsed.data;
  }

  private timeAllowed(start: StartLine): number {
    return Math.min(start.timeLimitMs, Date.parse(start.deadline) - Date.now());
  }

  private async listenForCancel(abort: RunAbort): Promise<void> {
    const { reader, writer } = this.props;
    for (let line = await reader.next(); line !== null;) {
      const parsed = this.parser.parse(cancelLineSchema, line);
      if (parsed.success) {
        writer.diagnostic(`Cancel requested: ${parsed.data.reason}`);
        abort.cancel();
      } else {
        writer.diagnostic(`Ignored stdin line: ${parsed.reason}`);
      }
      line = await reader.next();
    }
  }

  private async work(
    start: StartLine,
    abort: RunAbort,
    facts: SessionFacts,
  ): Promise<WorkOutcome> {
    const aborted = abort.aborted.then((reason): WorkOutcome => ({
      kind: 'aborted',
      reason,
    }));
    return Promise.race([this.query(start, abort, facts), aborted]);
  }

  private async query(
    start: StartLine,
    abort: RunAbort,
    facts: SessionFacts,
  ): Promise<WorkOutcome> {
    try {
      await this.props.claudeVersion.assertSupported(start.claudePath);
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }
      const messages = this.props.query({
        prompt: this.props.prompts.prompt(start),
        options: this.options(start, abort),
      });
      for await (const message of messages) {
        this.observe(message, facts);
        const summary = this.props.messages.summary(message);
        if (summary !== null) {
          return { kind: 'finished', summary };
        }
      }
      return { kind: 'finished', summary: null };
    } catch (error) {
      this.props.writer.diagnostic(`Run failed: ${String(error)}`);
      return abort.reason === null
        ? {
            kind: 'failed',
            failureCode:
              error instanceof ClaudeVersionTooOldError
                ? 'toolchain_missing'
                : 'runner_error',
            errors: [error instanceof Error ? error.message : 'The run failed'],
          }
        : { kind: 'aborted', reason: abort.reason };
    }
  }

  private observe(message: SDKMessage, facts: SessionFacts): void {
    const session = this.props.messages.session(message);
    if (session !== null) {
      facts.sessionId = session.sessionId;
      facts.pluginErrors = session.pluginErrors;
      this.props.writer.write(session);
    }
  }

  private options(start: StartLine, abort: RunAbort): Options {
    const options: Options = {
      abortController: abort.controller,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: this.props.prompts.instructions(),
      },
      pathToClaudeCodeExecutable: start.claudePath,
      cwd: start.cwd,
      canUseTool: async () => ({
        behavior: 'deny',
        message: 'This call is not permitted for this task.',
      }),
    };
    if (start.model !== undefined) {
      options.model = start.model;
    }
    return options;
  }

  private exitCode(outcome: string): number {
    if (outcome === 'done') {
      return exitCodes.done;
    }
    return outcome === 'failed' ? exitCodes.failed : exitCodes.stopped;
  }
}
