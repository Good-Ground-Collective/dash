import { rm } from 'node:fs/promises';

import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import { AnswerMapper } from '#src/services/dash-ask-router/answer-mapper.js';
import { AwayWatcher } from '#src/services/dash-ask-router/away-watcher.js';
import type { ClosedQuestion } from '#src/services/dash-ask-router/closed-question.js';
import { QuestionClosing } from '#src/services/dash-ask-router/question-closing.js';
import { SessionRole } from '#src/services/dash-ask-router/session-role.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';
import { PermissionAnswerMapper } from '#src/services/permission-router/decision/permission-answer-mapper.js';
import { PermissionCommandText } from '#src/services/permission-router/question/permission-command-text.js';
import type { PermissionInvocation } from '#src/services/permission-router/permission-invocation.js';
import { PermissionQuestion } from '#src/services/permission-router/question/permission-question.js';
import type { PermissionRequestOutput } from '#src/services/permission-router/decision/permission-request-output.js';
import { ToolCallFingerprint } from '#src/services/permission-router/tool-call/tool-call-fingerprint.js';
import {
  type ToolCallInput,
  toolCallInputSchema,
} from '#src/services/permission-router/tool-call/tool-call-input.js';
import { PresenceFile } from '#src/services/presence-cache/presence-file.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

const permissionRouterPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often the wait looks at `away.json` and the `.ran` mark and, when the file-system watch reports nothing, at the inbox.',
    ),
  waitMs: z
    .int()
    .positive()
    .default(900_000)
    .describe(
      'The longest the ask waits for Dash: 15 minutes. The ask expires then, and Dash refuses a later answer.',
    ),
  timeoutMs: z
    .int()
    .positive()
    .default(960_000)
    .describe(
      "The hook's `timeout` in `hooks.json`; Claude Code kills the hook, and shows the terminal dialog, when it runs this long.",
    ),
  withdrawMarginMs: z
    .int()
    .nonnegative()
    .default(5_000)
    .describe(
      'How long before `timeoutMs` the hook withdraws its ask at the latest, so the withdrawal is written before Claude Code kills it.',
    ),
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the ask and its withdrawal are published.'),
});

export type PermissionRouterProps = z.input<typeof permissionRouterPropsSchema>;

/** Sends a Claude Code permission prompt to Dash when the routing rule says so, and returns Dash's decision. */
export interface PermissionRouter {
  /** True when this invocation is a permission request that goes to Dash: not `AskUserQuestion`, a relay that could send it, and an orchestrator session or "I'm away" on. */
  routes(invocation: PermissionInvocation): Promise<boolean>;

  /**
   * Writes the ask, calls `onQuestionWritten` so the relay can forward it, and waits. Returns what
   * to print when Dash decided, and `undefined` when the terminal prompt should decide: the ask
   * went unanswered for 15 minutes, "I'm away" turned off, a signal ended the hook, the tool already
   * ran after an answer in the terminal, or the answer allowed nothing. The ask is withdrawn in
   * all of those but the one where the tool ran, which closes it as answered in the terminal.
   */
  ask(
    invocation: Pick<PermissionInvocation, 'stdin'> & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
    },
  ): Promise<PermissionRequestOutput | undefined>;
}

/** A `PermissionRouter` that talks to Dash through the session mailbox. */
export class MailboxPermissionRouter implements PermissionRouter {
  private readonly config: HooksConfig;
  private readonly pollIntervalMs: number;
  private readonly holdMs: number;
  private readonly writer: MailboxWriter;
  private readonly closing: QuestionClosing;
  private readonly away: AwayWatcher;
  private readonly pending: PendingPermissions;

  constructor(props: PermissionRouterProps) {
    const valid = permissionRouterPropsSchema.parse(props);

    this.config = valid.config;
    this.pollIntervalMs = valid.pollIntervalMs;
    this.holdMs = Math.min(
      valid.waitMs,
      Math.max(1, valid.timeoutMs - valid.withdrawMarginMs),
    );
    this.writer = valid.writer;
    this.closing = new QuestionClosing({ writer: valid.writer });
    this.away = new AwayWatcher({
      presence: new PresenceFile({ config: valid.config }),
      intervalMs: valid.pollIntervalMs,
    });
    this.pending = new PendingPermissions({ config: valid.config });
  }

  async routes(invocation: PermissionInvocation): Promise<boolean> {
    if (
      invocation.command !== 'permission-request' ||
      invocation.harness !== 'claude-code'
    ) {
      return false;
    }

    const input = toolCallInputSchema.safeParse(invocation.stdin.trim());
    if (
      !input.success ||
      input.data.toolName === 'AskUserQuestion' ||
      !PermissionCommandText.of(input.data).fits
    ) {
      return false;
    }
    const readiness = RelayLauncher.readiness({
      config: this.config,
      relayConfig: invocation.relayConfig,
    });
    if (readiness === 'unconfigured' || readiness === 'halted') {
      return false;
    }

    return (
      (await SessionRole.isOrchestrator(this.mailbox(input.data.sessionId))) ||
      (await this.away.isAway())
    );
  }

  async ask(
    invocation: Pick<PermissionInvocation, 'stdin'> & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
    },
  ): Promise<PermissionRequestOutput | undefined> {
    const call = toolCallInputSchema.parse(invocation.stdin.trim());
    const shown = PermissionCommandText.of(call);
    if (!shown.fits) {
      return undefined;
    }

    const mailbox = this.mailbox(call.sessionId);
    const question = PermissionQuestion.build({
      call,
      command: shown.text,
      now: invocation.now,
      waitMs: this.holdMs,
    });
    const fingerprint = ToolCallFingerprint.of(call);
    const closed = {
      mailbox,
      questionId: question.id,
      sessionId: call.sessionId,
    };

    await this.pending.register({ ...closed, fingerprint });
    try {
      await this.writer.publish({ mailbox, envelope: question });
      await invocation.onQuestionWritten();

      return await this.settle({
        call,
        question,
        fingerprint,
        interrupt: invocation.interrupt,
        watchAway: !(await SessionRole.isOrchestrator(mailbox)),
      });
    } catch (cause) {
      await this.closing
        .withdraw({ ...closed, reason: 'agent' })
        .catch(() => undefined);
      throw cause;
    } finally {
      await this.pending.release(closed);
    }
  }

  private async settle(props: {
    call: ToolCallInput;
    question: AgentQuestion;
    fingerprint: string;
    interrupt: AbortSignal | undefined;
    watchAway: boolean;
  }): Promise<PermissionRequestOutput | undefined> {
    const { call, question } = props;
    const closed = {
      mailbox: this.mailbox(call.sessionId),
      questionId: question.id,
      sessionId: call.sessionId,
    };
    const abort = new AbortController();
    const watchers = [
      this.pending.watchRan({
        ...closed,
        intervalMs: this.pollIntervalMs,
        onRan: () => {
          abort.abort();
        },
      }),
      ...(props.watchAway
        ? [
            this.away.watch(() => {
              abort.abort();
            }),
          ]
        : []),
    ];

    try {
      const outcome = await new MailboxAnswerWaiter({
        mailboxRoot: this.config.mailboxRoot,
        sessionId: call.sessionId,
        pollIntervalMs: this.pollIntervalMs,
      }).wait({
        questionId: question.id,
        timeoutMs: this.holdMs,
        signal:
          props.interrupt === undefined
            ? abort.signal
            : AbortSignal.any([abort.signal, props.interrupt]),
      });

      return await this.conclude({ ...props, outcome, closed });
    } finally {
      for (const watcher of watchers) {
        clearInterval(watcher);
      }
    }
  }

  private async conclude(props: {
    fingerprint: string;
    question: AgentQuestion;
    interrupt: AbortSignal | undefined;
    outcome: AnswerOutcome;
    closed: ClosedQuestion;
  }): Promise<PermissionRequestOutput | undefined> {
    const { outcome, closed } = props;

    if (await this.pending.hasRan(closed)) {
      await this.discard(outcome);
      return undefined;
    }
    if (outcome.status === 'refused') {
      await rm(outcome.file, { force: true });
      return undefined;
    }
    if (props.interrupt?.aborted === true || outcome.status !== 'answered') {
      const awayOff =
        props.interrupt?.aborted !== true && outcome.status === 'cancelled';
      await this.closing.withdraw({
        ...closed,
        reason: awayOff ? 'away-off' : 'agent',
      });
      return undefined;
    }

    const answer = AnswerMapper.read(props.question.id, outcome);
    await rm(outcome.file, { force: true });
    const output =
      answer.outcome === 'answered'
        ? PermissionAnswerMapper.output(answer)
        : undefined;
    if (output === undefined) {
      await this.closing.withdraw({ ...closed, reason: 'agent' });
      return undefined;
    }
    if (output.hookSpecificOutput.decision.behavior === 'allow') {
      await this.pending.allowedFromDash({
        sessionId: closed.sessionId,
        fingerprint: props.fingerprint,
      });
    }

    return output;
  }

  /** An answer that arrived as the tool ran in the terminal is moot, so its file is removed. */
  private async discard(outcome: AnswerOutcome): Promise<void> {
    if ('file' in outcome) {
      await rm(outcome.file, { force: true });
    }
  }

  private mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
  }
}
