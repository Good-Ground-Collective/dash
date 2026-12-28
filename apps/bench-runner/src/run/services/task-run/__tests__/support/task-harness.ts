import { PassThrough } from 'node:stream';

import {
  MailboxTaskArtifactPublisher,
  MailboxTaskPermissionAsk,
} from '@good-ground-collective/dash-hooks/task-runtime';

import { z } from 'zod';

import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import { ReadlineLineReader } from '#src/protocol/services/line-reader/readline-line-reader.ts';
import { StreamLineWriter } from '#src/protocol/services/line-writer/stream-line-writer.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';
import { MailboxAnswerPublisher } from '#src/run/services/answer-publisher/mailbox-answer-publisher.ts';
import type { ClaudeVersionCheck } from '#src/run/services/claude-version-check/claude-version-check.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { OwnerTaskPermissions } from '#src/run/services/task-permissions/owner-task-permissions.ts';
import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';
import { SdkTaskResultBuilder } from '#src/run/services/task-result-builder/sdk-task-result-builder.ts';
import type { PluginFolders } from '#src/run/services/plugin-folders/plugin-folders.ts';
import { AgentTaskRun } from '#src/run/services/task-run/agent-task-run.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { DenyingTaskPermissions } from '#src/run/services/task-run/__tests__/support/denying-task-permissions.ts';
import { RecordingAnswerPublisher } from '#src/run/services/task-run/__tests__/support/recording-answer-publisher.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';

const lineTypeSchema = z.object({ type: z.string() });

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
    pluginFolders?: PluginFolders;
    mailboxRoot?: string;
    answerPublisher?: AnswerPublisher;
    commands?: CommandRunner;
  }) {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    stdout.on('data', (chunk: Buffer) => {
      this.stdoutChunks.push(chunk.toString('utf8'));
    });
    stderr.on('data', (chunk: Buffer) => {
      this.stderrChunks.push(chunk.toString('utf8'));
    });
    const writer = new StreamLineWriter({ stdout, stderr });
    this.taskRun = new AgentTaskRun({
      reader: new ReadlineLineReader({ input: this.stdin }),
      writer,
      query: props.query.query,
      commands: props.commands ?? {
        run: () => Promise.reject(new Error('No command is scripted')),
      },
      versionCheck: props.versionCheck ?? {
        assertSupported: () => Promise.resolve(),
      },
      pluginFolders: props.pluginFolders ?? {
        assertSingle: () => Promise.resolve(),
      },
      translator: new AgentSdkMessageTranslator(),
      taskPrompt: new BenchTaskPrompt(),
      resultBuilder: new SdkTaskResultBuilder({
        answerLimitBytes: runnerConfig.answerLimitBytes,
      }),
      permissions: TaskHarness.permissionsFor({
        root: props.mailboxRoot,
        writer,
      }),
      answerPublisher:
        props.answerPublisher ?? TaskHarness.publisherFor(props.mailboxRoot),
      runnerVersion: runnerConfig.runnerVersion,
      sdkVersion: runnerConfig.sdkVersion,
    });
  }

  get stdoutLines(): string[] {
    return this.stdoutChunks.join('').split('\n').filter(Boolean);
  }

  get lineTypes(): string[] {
    return this.stdoutLines.map(
      (line) => lineTypeSchema.parse(JSON.parse(line)).type,
    );
  }

  get result(): ResultLine {
    return resultLineSchema.parse(JSON.parse(this.stdoutLines.at(-1) ?? ''));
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

  sendMessage(
    text: string,
    images: { mediaType: string; data: string }[] = [],
    id = 'message-1',
  ): void {
    this.send(JSON.stringify({ type: 'message', id, text, images }));
  }

  sendInterrupt(): void {
    this.send('{"type":"interrupt"}');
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

  /** Lets stream callbacks run, without moving the faked clock, until stderr holds `text`. */
  async untilStderr(text: string): Promise<void> {
    for (
      let turn = 0;
      turn < 200 && !this.stderrText.includes(text);
      turn += 1
    ) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  }

  static create(steps: ScriptStep[], interruptError?: string): HarnessRun {
    const query = new ScriptedQuery(
      interruptError === undefined ? { steps } : { steps, interruptError },
    );
    return { query, harness: new TaskHarness({ query }) };
  }

  /** Real permission prompts on the mailbox at `root`, or a fake that denies when there is none. */
  private static permissionsFor(props: {
    root: string | undefined;
    writer: LineWriter;
  }): TaskPermissions {
    return props.root === undefined
      ? new DenyingTaskPermissions()
      : new OwnerTaskPermissions({
          ask: new MailboxTaskPermissionAsk({ pollIntervalMs: 20 }),
          writer: props.writer,
          mailboxRoot: props.root,
          deadlineMarginMs: runnerConfig.permissionDeadlineMarginMs,
        });
  }

  /** Real publishing on the mailbox at `root`, or a fake that accepts when there is none. */
  private static publisherFor(root: string | undefined): AnswerPublisher {
    return root === undefined
      ? new RecordingAnswerPublisher()
      : new MailboxAnswerPublisher({
          publisher: new MailboxTaskArtifactPublisher({
            pollIntervalMs: 20,
            waitLimitMs: 10_000,
          }),
          mailboxRoot: root,
          titleLimit: runnerConfig.artifactTitleLimit,
          contentLimitBytes: runnerConfig.artifactContentLimitBytes,
        });
  }
}
