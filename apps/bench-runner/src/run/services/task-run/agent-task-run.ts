import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';
import type { z } from 'zod';

import { cancelLineSchema } from '#src/protocol/contracts/cancel-line.schema.ts';
import { startLineSchema } from '#src/protocol/contracts/start-line.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { exitCodes } from '#src/run/definitions/exit-codes/exit-codes.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { WorkOutcome } from '#src/run/definitions/work-outcome/work-outcome.ts';
import { ClaudeVersionTooOldError } from '#src/run/errors.ts';
import { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import { agentTaskRunPropsSchema } from '#src/run/services/task-run/agent-task-run-props.ts';
import type { AgentTaskRunProps } from '#src/run/services/task-run/agent-task-run-props.ts';
import type { TaskRun } from '#src/run/services/task-run/task-run.ts';

export class AgentTaskRun implements TaskRun {
  private readonly props: AgentTaskRunProps;
  private readonly parser: JsonLineParser = new ZodJsonLineParser();
  private publishing = false;

  constructor(props: z.input<typeof agentTaskRunPropsSchema>) {
    this.props = agentTaskRunPropsSchema.parse(props);
  }

  async run(): Promise<number> {
    const start = await this.readStart();
    if (start === null) {
      return exitCodes.badInput;
    }

    const { writer } = this.props;
    writer.write({
      type: 'ready',
      protocol: runnerConfig.protocolVersion,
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
    await this.props.permissions.idle();
    if (outcome.kind === 'finished' && outcome.artifact !== null) {
      writer.write(outcome.artifact);
    }

    const result = this.props.resultBuilder.build({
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
    const querying = this.query(start, abort, facts);
    const outcome = await Promise.race([querying, aborted]);
    return outcome.kind === 'aborted' && this.publishing ? querying : outcome;
  }

  private async query(
    start: StartLine,
    abort: RunAbort,
    facts: SessionFacts,
  ): Promise<WorkOutcome> {
    try {
      await this.props.versionCheck.assertSupported(start.claudePath);
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }

      const messages = this.props.query({
        prompt: this.props.taskPrompt.prompt(start),
        options: this.options(start, abort, facts),
      });
      for await (const message of messages) {
        if (abort.reason !== null) {
          return { kind: 'aborted', reason: abort.reason };
        }

        this.observe(message, facts);
        const summary = this.props.translator.summary(message);
        if (summary !== null) {
          return await this.finished({ start, summary, abort });
        }
      }

      return { kind: 'finished', summary: null, artifact: null };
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

  private async finished(props: {
    start: StartLine;
    summary: SdkResultSummary;
    abort: RunAbort;
  }): Promise<WorkOutcome> {
    const { summary, abort } = props;
    if (!summary.succeeded) {
      return { kind: 'finished', summary, artifact: null };
    }

    this.publishing = true;
    const artifact = await this.props.answerPublisher.publish({
      start: props.start,
      sessionId: summary.sessionId,
      answer: summary.answer,
      signal: abort.controller.signal,
    });
    return { kind: 'finished', summary, artifact };
  }

  private observe(message: SDKMessage, facts: SessionFacts): void {
    const session = this.props.translator.session(message);
    if (session !== null) {
      facts.sessionId = session.sessionId;
      facts.pluginErrors = session.pluginErrors;
      this.props.writer.write(session);
    }
  }

  /**
   * The options the query runs with. The task's folder is a fresh worktree of a
   * repository the bench owner cloned, holding only committed files and so no
   * `settings.local.json`, or an empty scratch folder. Only the bench owner can
   * queue tasks, so the project settings loaded here are the same ones the owner
   * gets running `claude` in that repository. `permissionMode` stays `default` because the
   * other modes skip `canUseTool`, which would keep the prompts from the owner.
   */
  private options(
    start: StartLine,
    abort: RunAbort,
    facts: SessionFacts,
  ): Options {
    const options: Options = {
      abortController: abort.controller,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: this.props.taskPrompt.instructions(),
      },
      pathToClaudeCodeExecutable: start.claudePath,
      cwd: start.cwd,
      canUseTool: (toolName, input, details) =>
        this.props.permissions.decide({
          start,
          sessionId: facts.sessionId,
          toolName,
          input,
          toolUseId: details.toolUseID,
          signal: AbortSignal.any([details.signal, abort.controller.signal]),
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
