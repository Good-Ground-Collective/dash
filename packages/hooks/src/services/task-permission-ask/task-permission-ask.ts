import {
  agentAnswer,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import { FileMailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import { PermissionAnswerMapper } from '#src/services/permission-router/decision/permission-answer-mapper.js';
import { PermissionCommandText } from '#src/services/permission-router/question/permission-command-text.js';
import { PermissionQuestion } from '#src/services/permission-router/question/permission-question.js';
import type { ToolCallInput } from '#src/services/permission-router/tool-call/tool-call-input.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';
import { TaskPermissionRefusedError } from '#src/services/task-permission-ask/task-permission-errors.js';
import {
  taskPermissionRequestSchema,
  type TaskPermissionAskRequest,
  type TaskPermissionResult,
} from '#src/services/task-permission-ask/task-permission-request.js';

const taskPermissionAskPropsSchema = z.object({
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often the wait looks for the answer when the file-system watch reports nothing.',
    ),
});

export type TaskPermissionAskProps = z.input<
  typeof taskPermissionAskPropsSchema
>;

/** Asks the owner, in Dash, whether a task session may run one tool call. */
export interface TaskPermissionAsk {
  ask(request: TaskPermissionAskRequest): Promise<TaskPermissionResult>;
}

/**
 * A `TaskPermissionAsk` on the session mailbox. It writes the same permission `agent.question`
 * the `PermissionRequest` hook writes, so Dash shows the same Allow/Deny card, and waits for the
 * answer until `expiresAt`. Dash refuses a permission question that expires more than 16 minutes
 * after it is asked, so a longer `expiresAt` is refused here, before anything is written.
 *
 * Nothing is written, and no `questionId` is returned, when the signal is already aborted (a
 * `deny` with "The task was stopped.") or `expiresAt` has already passed (`expired`). A prompt
 * still open when the signal aborts is withdrawn and answered the same `deny`; one still open at
 * `expiresAt` is withdrawn and `expired`. If `onWaiting` or the wait throws, the question is
 * withdrawn once and the error rethrown. On every path a failure to write the withdrawal is
 * swallowed: it never replaces the result or the original error.
 */
export class MailboxTaskPermissionAsk implements TaskPermissionAsk {
  /** The longest a permission question may live, as Mission Control enforces it. */
  private readonly maxLifetimeMs = 16 * 60_000;
  private readonly stoppedMessage = 'The task was stopped.';
  private readonly writer = new FileMailboxWriter();
  private readonly pollIntervalMs: number;
  private readonly closing: QuestionClosing;

  constructor(props: TaskPermissionAskProps = {}) {
    this.pollIntervalMs =
      taskPermissionAskPropsSchema.parse(props).pollIntervalMs;
    this.closing = new QuestionClosing({ writer: this.writer });
  }

  async ask(request: TaskPermissionAskRequest): Promise<TaskPermissionResult> {
    const valid = taskPermissionRequestSchema.parse(request);
    const now = new Date();
    const waitMs = valid.expiresAt.getTime() - now.getTime();

    if (waitMs > this.maxLifetimeMs) {
      throw new TaskPermissionRefusedError({
        detail: `The question for ${valid.toolUseId} would expire in ${Math.round(waitMs / 1000)} seconds; Dash refuses a permission question that lives longer than ${this.maxLifetimeMs / 1000} seconds.`,
      });
    }
    if (valid.signal?.aborted === true) {
      return {
        decision: 'deny',
        message: this.stoppedMessage,
      };
    }
    if (waitMs <= 0) {
      return { decision: 'expired' };
    }

    const call: ToolCallInput = {
      sessionId: valid.sessionId,
      agentId: undefined,
      toolName: valid.toolName,
      toolInput: valid.input,
      cwd: valid.cwd ?? process.cwd(),
      reason: undefined,
    };
    const shown = PermissionCommandText.of(call);

    if (!shown.fits) {
      throw new TaskPermissionRefusedError({
        detail: `The input of ${valid.toolName} (${valid.toolUseId}) is too long to show the owner whole.`,
      });
    }

    const built = PermissionQuestion.build({
      call,
      command: shown.text,
      now,
      waitMs,
    });
    const question =
      valid.links === undefined
        ? built
        : MailboxTaskPermissionAsk.withLinks(built, valid.links);
    const mailbox = new SessionMailbox({
      root: valid.mailboxRoot,
      sessionId: valid.sessionId,
    });

    if (valid.links !== undefined) {
      agentQuestion.schema.parse(question);
    }

    await this.writer.publish({ mailbox, envelope: question });

    const outcome = await this.waitForAnswer({
      valid,
      mailbox,
      questionId: question.id,
      waitMs,
    });

    return this.result({ valid, mailbox, questionId: question.id, outcome });
  }

  /** Reports the question as waiting and waits for its answer. Whatever throws withdraws the question once. */
  private async waitForAnswer(props: {
    valid: z.output<typeof taskPermissionRequestSchema>;
    mailbox: SessionMailbox;
    questionId: string;
    waitMs: number;
  }): Promise<AnswerOutcome> {
    const { valid, mailbox, questionId } = props;

    try {
      await valid.onWaiting?.(questionId);

      return await new MailboxAnswerWaiter({
        mailboxRoot: valid.mailboxRoot,
        sessionId: valid.sessionId,
        pollIntervalMs: this.pollIntervalMs,
      }).wait({ questionId, timeoutMs: props.waitMs, signal: valid.signal });
    } catch (error) {
      await this.withdraw({ valid, mailbox, questionId });
      throw error;
    }
  }

  private async result(props: {
    valid: z.output<typeof taskPermissionRequestSchema>;
    mailbox: SessionMailbox;
    questionId: string;
    outcome: AnswerOutcome;
  }): Promise<TaskPermissionResult> {
    const { questionId, outcome } = props;

    if (outcome.status === 'answered') {
      return {
        questionId,
        ...MailboxTaskPermissionAsk.decision(outcome.content),
      };
    }
    if (outcome.status === 'refused') {
      return {
        questionId,
        decision: 'deny',
        message: PermissionAnswerMapper.DEFAULT_DENY_MESSAGE,
      };
    }

    await this.withdraw(props);

    return outcome.status === 'timed-out'
      ? { questionId, decision: 'expired' }
      : {
          questionId,
          decision: 'deny',
          message: this.stoppedMessage,
        };
  }

  private async withdraw(props: {
    valid: z.output<typeof taskPermissionRequestSchema>;
    mailbox: SessionMailbox;
    questionId: string;
  }): Promise<void> {
    await this.closing
      .withdraw({
        mailbox: props.mailbox,
        questionId: props.questionId,
        sessionId: props.valid.sessionId,
        reason: 'agent',
      })
      .catch(() => undefined);
  }

  private static decision(
    content: string,
  ): Pick<TaskPermissionResult, 'decision' | 'message'> {
    const answer = jsonLineSchema.pipe(agentAnswer.schema).safeParse(content);
    const output = answer.success
      ? PermissionAnswerMapper.output(answer.data.payload)
      : undefined;
    const decision = output?.hookSpecificOutput.decision;

    if (decision?.behavior === 'allow') {
      return { decision: 'allow' };
    }

    return {
      decision: 'deny',
      message:
        decision?.behavior === 'deny'
          ? decision.message
          : PermissionAnswerMapper.DEFAULT_DENY_MESSAGE,
    };
  }

  private static withLinks(
    question: AgentQuestion,
    links: NonNullable<AgentQuestion['payload']['links']>,
  ): AgentQuestion {
    return { ...question, payload: { ...question.payload, links } };
  }
}
