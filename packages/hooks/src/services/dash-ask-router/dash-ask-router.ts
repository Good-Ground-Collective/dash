import { readFile, rm } from 'node:fs/promises';

import {
  agentAnswer,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import {
  SessionMailbox,
  sessionDescriptorSchema,
} from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { PresenceFile } from '#src/services/presence-cache/presence-file.js';
import {
  AnswerMapper,
  type DashAskOutput,
} from '#src/services/dash-ask-router/answer-mapper.js';
import {
  type AskedQuestions,
  askedQuestionsSchema,
} from '#src/services/dash-ask-router/asked-questions-schema.js';
import { OrderedEnvelopeId } from '#src/services/dash-ask-router/ordered-envelope-id.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const dashAskRouterPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often the wait looks at `away.json` and, when the file-system watch reports nothing, at the inbox.',
    ),
  timeoutMs: z
    .int()
    .positive()
    .default(3_600_000)
    .describe(
      "The hook's `timeout` in `hooks.json`; Claude Code kills the hook, and shows the terminal dialog, when it runs this long.",
    ),
  withdrawMarginMs: z
    .int()
    .nonnegative()
    .default(5_000)
    .describe(
      'How long before `timeoutMs` the hook withdraws its question, so the withdrawal is written before Claude Code kills it.',
    ),
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the question and its withdrawal are published.'),
});

export type DashAskRouterProps = z.input<typeof dashAskRouterPropsSchema>;

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

const rawAskSchema = jsonLineSchema.pipe(
  z.looseObject({
    tool_input: z.looseObject({ questions: z.array(z.unknown()).min(1) }),
  }),
);

export type { DashAskOutput };

/** One `PreToolUse` invocation, as the hook received it. */
export interface DashAskInvocation {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
}

/** Sends a plain `AskUserQuestion` to Dash when the routing rule says so, and answers the tool from Dash's reply. */
export interface DashAskRouter {
  /** True when this invocation is an ask that goes to Dash: an orchestrator session, or "I'm away" is on. */
  routes(invocation: DashAskInvocation): Promise<boolean>;

  /**
   * Writes the question, calls `onQuestionWritten` so the relay can forward it, and waits. Returns
   * what to print when Dash answered, and `undefined` when the terminal dialog should appear
   * instead: the question was withdrawn, cancelled, or went unanswered until the timeout.
   * When `interrupt` aborts, the question is withdrawn with reason `agent` and nothing is returned.
   */
  ask(
    invocation: DashAskInvocation & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
    },
  ): Promise<DashAskOutput | undefined>;
}

/**
 * A `DashAskRouter` that talks to Dash through the session mailbox. An orchestrator session
 * (`role: orchestrator` in its `session.json`) always routes; any other session routes only while
 * `away.json` says the owner is away, and takes its question back when that changes.
 */
export class MailboxDashAskRouter implements DashAskRouter {
  private readonly config: HooksConfig;
  private readonly pollIntervalMs: number;
  private readonly holdMs: number;
  private readonly writer: MailboxWriter;
  private readonly presence: PresenceFile;

  constructor(props: DashAskRouterProps) {
    const valid = dashAskRouterPropsSchema.parse(props);

    this.config = valid.config;
    this.pollIntervalMs = valid.pollIntervalMs;
    this.holdMs = Math.max(1, valid.timeoutMs - valid.withdrawMarginMs);
    this.writer = valid.writer;
    this.presence = new PresenceFile({ config: valid.config });
  }

  async routes(invocation: DashAskInvocation): Promise<boolean> {
    if (invocation.command !== 'pre-tool-use') {
      return false;
    }
    if (invocation.harness !== 'claude-code') {
      return false;
    }

    const input = hookStdinSchema.safeParse(invocation.stdin.trim());
    const raw = rawAskSchema.safeParse(invocation.stdin.trim());
    if (
      !input.success ||
      !raw.success ||
      input.data.toolName !== 'AskUserQuestion'
    ) {
      return false;
    }

    return (
      (await this.isOrchestrator(this.mailbox(input.data.sessionId))) ||
      (await this.isAway())
    );
  }

  async ask(
    invocation: DashAskInvocation & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
    },
  ): Promise<DashAskOutput | undefined> {
    const stdin = invocation.stdin.trim();
    const input = hookStdinSchema.parse(stdin);
    const raw = rawAskSchema.parse(stdin);
    const mailbox = this.mailbox(input.sessionId);
    const asked = askedQuestionsSchema.parse(raw.tool_input.questions);

    const question = agentQuestion.schema.parse({
      schemaVersion: agentQuestion.version,
      kind: agentQuestion.kind,
      id: OrderedEnvelopeId.at(invocation.now.getTime()),
      emittedAt: invocation.now.toISOString(),
      payload: MailboxDashAskRouter.payload(input, asked),
    });
    await this.writer.publish({ mailbox, envelope: question });

    try {
      await invocation.onQuestionWritten();

      return await this.settle({
        mailbox,
        question,
        asked,
        questions: raw.tool_input.questions,
        now: invocation.now,
        interrupt: invocation.interrupt,
        watchAway: !(await this.isOrchestrator(mailbox)),
      });
    } catch (cause) {
      await this.withdraw({ mailbox, question, reason: 'agent' }).catch(
        () => undefined,
      );
      throw cause;
    }
  }

  private async settle(props: {
    mailbox: SessionMailbox;
    question: z.output<typeof agentQuestion.schema>;
    asked: AskedQuestions;
    questions: unknown[];
    now: Date;
    interrupt: AbortSignal | undefined;
    watchAway: boolean;
  }): Promise<DashAskOutput | undefined> {
    const { mailbox, question } = props;
    const abort = new AbortController();
    const watcher = props.watchAway
      ? setInterval(() => {
          void this.isAway().then((away) => {
            if (!away) {
              abort.abort();
            }
          });
        }, this.pollIntervalMs)
      : undefined;

    try {
      const outcome = await new MailboxAnswerWaiter({
        mailboxRoot: this.config.mailboxRoot,
        sessionId: question.payload.sessionId,
        pollIntervalMs: this.pollIntervalMs,
      }).wait({
        questionId: question.id,
        timeoutMs: this.holdMs,
        signal:
          props.interrupt === undefined
            ? abort.signal
            : AbortSignal.any([abort.signal, props.interrupt]),
      });

      const interrupted = props.interrupt?.aborted === true;
      if (interrupted || outcome.status !== 'answered') {
        await this.giveUp({ mailbox, question, outcome, interrupted });
        return undefined;
      }

      const answer = AnswerMapper.read(question.id, outcome);
      await rm(outcome.file, { force: true });
      if (answer.outcome !== 'answered') {
        await this.withdraw({ mailbox, question, reason: 'agent' });
        return undefined;
      }

      return AnswerMapper.output(
        props.questions,
        AnswerMapper.answers(props.asked, answer),
      );
    } finally {
      clearInterval(watcher);
    }
  }

  /** Releases the terminal dialog without an answer. A question Dash refused is already settled, so its refusal is removed and nothing is withdrawn. */
  private async giveUp(props: {
    mailbox: SessionMailbox;
    question: z.output<typeof agentQuestion.schema>;
    outcome: AnswerOutcome;
    interrupted: boolean;
  }): Promise<void> {
    const { outcome } = props;
    if (outcome.status === 'refused') {
      await rm(outcome.file, { force: true });
      return;
    }

    const awayOff = !props.interrupted && outcome.status === 'cancelled';
    await this.withdraw({
      mailbox: props.mailbox,
      question: props.question,
      reason: awayOff ? 'away-off' : 'agent',
    });
  }

  private async withdraw(props: {
    mailbox: SessionMailbox;
    question: z.output<typeof agentQuestion.schema>;
    reason: 'away-off' | 'agent';
  }): Promise<void> {
    const withdrawal = agentAnswer.schema.parse({
      schemaVersion: agentAnswer.version,
      kind: agentAnswer.kind,
      id: OrderedEnvelopeId.after(props.question.id, Date.now()),
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: props.question.id,
        sessionId: props.question.payload.sessionId,
        outcome: 'withdrawn',
        reason: props.reason,
        answeredIn: 'terminal',
        answers: [],
      },
    });

    await this.writer.publish({
      mailbox: props.mailbox,
      envelope: withdrawal,
    });
  }

  private mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
  }

  /** A missing or unreadable `away.json` means not away. */
  private async isAway(): Promise<boolean> {
    return (await this.presence.read())?.away === true;
  }

  /** A missing or unreadable descriptor means a worker. */
  private async isOrchestrator(mailbox: SessionMailbox): Promise<boolean> {
    const text = await readFile(mailbox.sessionDescriptorFile, 'utf8').catch(
      () => '',
    );
    const descriptor = jsonLineSchema
      .pipe(sessionDescriptorSchema)
      .safeParse(text);

    return descriptor.success && descriptor.data.role === 'orchestrator';
  }

  private static payload(
    input: z.output<typeof hookInputSchema>,
    asked: AskedQuestions,
  ) {
    const workspace = WorkspaceProbe.describe(input.cwd);
    const where =
      workspace?.repository === undefined
        ? ''
        : ` in ${workspace.repository}${workspace.branch === undefined ? '' : ` on branch ${workspace.branch}`}`;

    return {
      sessionId: input.sessionId,
      agentId: input.agentId,
      harness: 'claude-code',
      links:
        workspace?.repository === undefined
          ? undefined
          : { repository: workspace.repository, branch: workspace.branch },
      context: `A Claude Code session working${where} is stopped on this question and continues as soon as it is answered.`,
      questions: asked.map((item) => ({
        question: item.question,
        header: item.header,
        multiSelect: item.multiSelect,
        options: item.options.map((option) => ({
          label: option.label,
          description: option.description,
          preview: option.preview,
        })),
      })),
      blocking: true,
      toolUseId: input.toolUseId,
    };
  }
}
