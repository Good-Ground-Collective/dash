import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import { AwayWatcher } from '#src/services/away-watcher/away-watcher.js';
import { DashSessionRule } from '#src/services/dash-session-rule/dash-session-rule.js';
import type { ClosedQuestion } from '#src/services/question-closing/closed-question.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';
import { SessionRole } from '#src/services/session-role/session-role.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { NotificationAbsorption } from '#src/services/permission-router/pending/notification-absorption.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';
import { PermissionCommandText } from '#src/services/permission-router/question/permission-command-text.js';
import type { PermissionInvocation } from '#src/services/permission-router/permission-invocation.js';
import type { PermissionSettlement } from '#src/services/permission-router/permission-settlement.js';
import { PermissionConclusion } from '#src/services/permission-router/decision/permission-conclusion.js';
import { UndecidedPermission } from '#src/services/permission-router/undecided/undecided-permission.js';
import type { PermissionFallback } from '#src/services/permission-router/undecided/permission-fallback.js';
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
  rule: z
    .instanceof(DashSessionRule)
    .optional()
    .describe(
      'Which sessions have their prompts taken in Dash. Defaults to the rule read from this machine.',
    ),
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
  deliveryWaitMs: z
    .int()
    .nonnegative()
    .default(30_000)
    .describe(
      'The longest the fallback heartbeat of a prompt that went back to the terminal waits for the withdrawal to be delivered. It is cut short so it ends before `timeoutMs`.',
    ),
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the ask and its withdrawal are published.'),
});

export type PermissionRouterProps = z.input<typeof permissionRouterPropsSchema>;

/** Sends a Claude Code permission prompt to Dash when the routing rule says so, and returns Dash's decision. */
export interface PermissionRouter {
  /** True when this invocation is a permission request that goes to Dash: not in a task session, whose runner asks instead, not `AskUserQuestion`, a relay that could send it, and an orchestrator session, "I'm away" on, or a running mission whose Dash tool server is running. */
  routes(invocation: PermissionInvocation): Promise<boolean>;

  /**
   * Writes the ask, calls `onQuestionWritten` so the relay can forward it, and waits. Returns what
   * to print when Dash decided, and `undefined` when the terminal prompt should decide: the ask
   * went unanswered for 15 minutes, "I'm away" turned off (not for an orchestrator session or a running mission, which asks in Dash whatever "I'm away" says), a signal ended the hook, the tool already
   * ran after an answer in the terminal, or the answer allowed nothing. The ask is withdrawn in
   * all of those but the one where the tool ran, which closes it as answered in the terminal.
   *
   * With a `fallback`, a prompt that goes back to the terminal undecided (all of those but a
   * signal or the tool that ran, and an error too) writes one question heartbeat, after the
   * withdrawal has been delivered or a bounded wait has passed, so Dash still shows the session
   * as needing the person.
   */
  ask(
    invocation: Pick<PermissionInvocation, 'stdin'> & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
      fallback?: PermissionFallback | undefined;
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
  private readonly rule: DashSessionRule;
  private readonly pending: PendingPermissions;
  private readonly undecided: UndecidedPermission;
  private readonly conclusion: PermissionConclusion;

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
    this.rule = valid.rule ?? new DashSessionRule({ config: valid.config });
    this.pending = new PendingPermissions({ config: valid.config });
    this.conclusion = new PermissionConclusion({
      pending: this.pending,
      closing: this.closing,
    });
    this.undecided = new UndecidedPermission({
      config: valid.config,
      pending: this.pending,
      absorption: new NotificationAbsorption({ config: valid.config }),
      pollIntervalMs: valid.pollIntervalMs,
      deliveryWaitMs: Math.min(
        valid.deliveryWaitMs,
        Math.max(0, valid.timeoutMs - this.holdMs - valid.withdrawMarginMs),
      ),
    });
  }

  async routes(invocation: PermissionInvocation): Promise<boolean> {
    if (
      this.config.taskId !== undefined ||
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
    if (
      !RelayLauncher.canDeliver({
        config: this.config,
        relayConfig: invocation.relayConfig,
      })
    ) {
      return false;
    }

    return (
      (await this.rule.asksByRoleOrAway(input.data.sessionId)) ||
      (await this.rule.runsMissionInDash(input.data.sessionId))
    );
  }

  async ask(
    invocation: Pick<PermissionInvocation, 'stdin'> & {
      now: Date;
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
      fallback?: PermissionFallback | undefined;
    },
  ): Promise<PermissionRequestOutput | undefined> {
    const call = toolCallInputSchema.parse(invocation.stdin.trim());
    const shown = PermissionCommandText.of(call);
    if (!shown.fits) {
      return undefined;
    }

    const question = PermissionQuestion.build({
      call,
      command: shown.text,
      now: invocation.now,
      waitMs: this.holdMs,
    });
    const ask = {
      mailbox: this.mailbox(call.sessionId),
      questionId: question.id,
      sessionId: call.sessionId,
    };

    return this.hold({ invocation, call, question, ask });
  }

  /** Registers, publishes and waits, and sees to it that the ask is withdrawn, reported if undecided, and released. */
  private async hold(props: {
    invocation: Pick<PermissionInvocation, 'stdin'> & {
      onQuestionWritten: () => Promise<void>;
      interrupt?: AbortSignal | undefined;
      fallback?: PermissionFallback | undefined;
    };
    call: ToolCallInput;
    question: AgentQuestion;
    ask: ClosedQuestion;
  }): Promise<PermissionRequestOutput | undefined> {
    const { invocation, call, question, ask } = props;
    const fingerprint = ToolCallFingerprint.of(call);
    let withdrawal: string | undefined;
    let written = false;
    const report = async () =>
      this.undecided.report({
        stdin: invocation.stdin,
        ask,
        agentId: call.agentId,
        withdrawal,
        interrupt: invocation.interrupt,
        fallback: invocation.fallback,
      });

    try {
      await this.pending.register({
        ...ask,
        fingerprint,
        agentId: call.agentId,
      });
      await this.writer.publish({ mailbox: ask.mailbox, envelope: question });
      written = true;
      await invocation.onQuestionWritten();

      const settled = await this.settle({
        call,
        question,
        ask,
        fingerprint,
        interrupt: invocation.interrupt,
        watchAway:
          !(await SessionRole.isOrchestrator(ask.mailbox)) &&
          !(await this.rule.runsMissionInDash(call.sessionId)),
      });
      withdrawal = settled.withdrawal;
      if (settled.output === undefined) {
        await report();
      }

      return settled.output;
    } catch (cause) {
      if (written) {
        withdrawal = await this.closing
          .withdraw({ ...ask, reason: 'agent' })
          .catch(() => undefined);
      }
      await report();
      throw cause;
    } finally {
      await this.pending.release(ask);
    }
  }

  private async settle(props: {
    call: ToolCallInput;
    question: AgentQuestion;
    ask: ClosedQuestion;
    fingerprint: string;
    interrupt: AbortSignal | undefined;
    watchAway: boolean;
  }): Promise<PermissionSettlement> {
    const { call, question, ask } = props;
    const abort = new AbortController();
    const watchers = [
      this.pending.watchRun({
        ...ask,
        intervalMs: this.pollIntervalMs,
        onRun: () => {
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

      return await this.conclusion.conclude({ ...props, outcome });
    } finally {
      for (const watcher of watchers) {
        clearInterval(watcher);
      }
    }
  }

  private mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
  }
}
