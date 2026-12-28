import type { z } from 'zod';

import { startLineSchema } from '#src/protocol/contracts/start-line.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { exitCodes } from '#src/run/definitions/exit-codes/exit-codes.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type {
  SessionEnd,
  WorkOutcome,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import {
  BoxedRunAsRootError,
  ClaudeVersionTooOldError,
} from '#src/run/errors.ts';
import type { SessionObserver } from '#src/run/services/session-observer/session-observer.ts';
import { SdkSessionObserver } from '#src/run/services/session-observer/sdk-session-observer.ts';
import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';
import type { ChatInputQueue } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import { AgentChatSession } from '#src/run/services/chat-session/agent-chat-session.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import { FlightRulesMissionControls } from '#src/run/services/mission-controls/flight-rules-mission-controls.ts';
import { FlightRulesMissionKeeper } from '#src/run/services/mission-keeper/flight-rules-mission-keeper.ts';
import type { MissionKeeper } from '#src/run/services/mission-keeper/mission-keeper.ts';
import { LineRestrictionConfirmation } from '#src/run/services/restriction-confirmation/line-restriction-confirmation.ts';
import type { RestrictionConfirmation } from '#src/run/services/restriction-confirmation/restriction-confirmation.ts';
import { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import { LineStepMessages } from '#src/run/services/step-messages/line-step-messages.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';
import type { AgentRunOptions } from '#src/run/services/task-run/agent-run-options/agent-run-options.ts';
import { SdkAgentRunOptions } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options.ts';
import { agentTaskRunPropsSchema } from '#src/run/services/task-run/agent-task-run-props.ts';
import type { AgentTaskRunProps } from '#src/run/services/task-run/agent-task-run-props.ts';
import { RunTimeLimit } from '#src/run/services/task-run/run-time-limit.ts';
import { StdinListener } from '#src/run/services/task-run/stdin-listener.ts';
import type { TaskRun } from '#src/run/services/task-run/task-run.ts';

export class AgentTaskRun implements TaskRun {
  private readonly props: AgentTaskRunProps;
  private readonly parser: JsonLineParser = new ZodJsonLineParser();
  private readonly runTimeLimit = new RunTimeLimit();
  private readonly sessionObserver: SessionObserver;
  private readonly runOptions: AgentRunOptions;
  private readonly restriction: RestrictionConfirmation;
  private readonly stepMessages: StepMessages;
  private publishing = false;
  private chat: ChatSession | null = null;

  constructor(props: z.input<typeof agentTaskRunPropsSchema>) {
    this.props = agentTaskRunPropsSchema.parse(props);
    this.stepMessages = new LineStepMessages({
      writer: this.props.writer,
      timeoutMs: runnerConfig.stepMessagesTimeoutMs,
    });
    this.restriction = new LineRestrictionConfirmation({
      writer: this.props.writer,
    });
    this.sessionObserver = new SdkSessionObserver(this.props);
    this.runOptions = new SdkAgentRunOptions({
      stepMessages: this.stepMessages,
      taskPrompt: this.props.taskPrompt,
      permissions: this.props.permissions,
    });
  }

  async run(): Promise<number> {
    const start = await this.readStart();
    if (start === null) {
      return exitCodes.badInput;
    }

    const { writer } = this.props;
    writer.write({
      type: 'ready',
      protocol: start.protocol,
      runnerVersion: this.props.runnerVersion,
      sdkVersion: this.props.sdkVersion,
    });

    const abort = new RunAbort();
    const timeAllowed = this.runTimeLimit.timeAllowed({
      start,
      now: Date.now(),
    });
    if (timeAllowed !== null) {
      abort.startTimer(timeAllowed);
    }
    const facts: SessionFacts = { sessionId: undefined, pluginErrors: [] };
    const { chat, controls } = this.chatServices(start, facts);
    this.chat = chat;
    void new StdinListener({
      reader: this.props.reader,
      writer: this.props.writer,
      stepMessages: this.stepMessages,
    }).listen({ abort, chat, controls });

    const startedAt = Date.now();
    const outcome = await this.work(start, abort, facts);
    abort.stop();
    await this.props.permissions.idle();
    if (outcome.kind === 'idle') {
      writer.write({
        type: 'idle',
        sessionId:
          outcome.sessionId ?? facts.sessionId ?? start.resumeSessionId,
        costUsd: outcome.costUsd,
        numTurns: outcome.numTurns,
      });
      this.props.reader.close();
      return exitCodes.done;
    }
    if (outcome.kind === 'finished' && outcome.artifact !== null) {
      writer.write(outcome.artifact);
    }

    const result = this.props.resultBuilder.build({
      outcome,
      facts:
        outcome.kind === 'mission-ended'
          ? { ...facts, sessionId: facts.sessionId ?? start.resumeSessionId }
          : facts,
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

  /** The session of a chat run, with the owner's controls when it is a mission chat. */
  private chatServices(start: StartLine, facts: SessionFacts) {
    if (start.kind !== 'chat') {
      return { chat: null, controls: null };
    }
    const queue = new AsyncChatInputQueue();
    const keeper = this.missionKeeper(start, queue);
    const chat = this.chatSession(start, queue, keeper);
    if (keeper === null || start.mission === undefined) {
      return { chat, controls: null };
    }
    const controls = new FlightRulesMissionControls({
      mission: start.mission,
      cwd: start.cwd,
      commands: this.props.commands,
      keeper,
      writer: this.props.writer,
      sessionId: () => facts.sessionId ?? start.resumeSessionId,
      commandTimeoutMs: runnerConfig.missionCommandTimeoutMs,
    });
    return { chat, controls };
  }

  private chatSession(
    start: StartLine,
    queue: ChatInputQueue,
    mission: MissionKeeper | null,
  ): ChatSession {
    return new AgentChatSession({
      writer: this.props.writer,
      translator: this.props.chatTranslator,
      queue,
      mission,
      stepMessages: this.stepMessages,
      deltaIntervalMs: runnerConfig.textDeltaIntervalMs,
      idleTimeoutMs: start.idleTimeoutMs ?? runnerConfig.defaultIdleTimeoutMs,
      first:
        start.resumeSessionId === undefined
          ? { text: start.question, images: [] }
          : null,
    });
  }

  private missionKeeper(
    start: StartLine,
    queue: ChatInputQueue,
  ): MissionKeeper | null {
    if (start.mission === undefined) {
      return null;
    }
    return new FlightRulesMissionKeeper({
      mission: start.mission,
      cwd: start.cwd,
      commands: this.props.commands,
      queue,
      prompts: this.props.taskPrompt,
      writer: this.props.writer,
      statusTimeoutMs: runnerConfig.missionStatusTimeoutMs,
      statusMaxBytes: runnerConfig.missionStatusMaxBytes,
      minDelayMs: runnerConfig.missionBackoffMinMs,
      maxDelayMs: runnerConfig.missionBackoffMaxMs,
      stopLimitMs: runnerConfig.missionStopLimitMs,
    });
  }

  private async work(
    start: StartLine,
    abort: RunAbort,
    facts: SessionFacts,
  ): Promise<SessionEnd> {
    const aborted = abort.aborted.then((reason): SessionEnd => ({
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
  ): Promise<SessionEnd> {
    try {
      await this.assertCanStart(start);
      await this.props.gitAuthor.apply(start.boxed?.gitAuthor ?? {});
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }

      const run = { start, abort, facts };
      if (this.chat !== null) {
        const options = this.runOptions.chat(run);
        this.restriction.assertApplied(start, options);
        const query = this.props.query({ prompt: this.chat.prompt(), options });
        this.restriction.confirm(start, options);
        return await this.chat.drive({
          query,
          observe: (message) => this.sessionObserver.observe(message, run),
          abort,
        });
      }

      const options = this.runOptions.research(run);
      this.restriction.assertApplied(start, options);
      const messages = this.props.query({
        prompt: this.props.taskPrompt.prompt(start),
        options,
      });
      this.restriction.confirm(start, options);
      for await (const message of messages) {
        if (abort.reason !== null) {
          return { kind: 'aborted', reason: abort.reason };
        }

        const failure = this.sessionObserver.observe(message, run);
        if (failure !== null) {
          return failure;
        }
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

  /** Refuses a run that Claude Code cannot be started for. */
  private async assertCanStart(start: StartLine): Promise<void> {
    if (start.boxed !== undefined && process.getuid?.() === 0) {
      throw new BoxedRunAsRootError();
    }
    await this.props.pluginFolders.assertSingle(start.boxed?.pluginPaths ?? []);
    await this.props.versionCheck.assertSupported(start.claudePath);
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

  private exitCode(outcome: string): number {
    if (outcome === 'done') {
      return exitCodes.done;
    }
    return outcome === 'failed' ? exitCodes.failed : exitCodes.stopped;
  }
}
