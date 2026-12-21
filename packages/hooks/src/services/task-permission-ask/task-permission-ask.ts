import {
  agentAnswer,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { PermissionAnswerMapper } from '#src/services/permission-router/decision/permission-answer-mapper.js';
import { PermissionCommandText } from '#src/services/permission-router/question/permission-command-text.js';
import { PermissionQuestion } from '#src/services/permission-router/question/permission-question.js';
import { toolCallInputSchema } from '#src/services/permission-router/tool-call/tool-call-input.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';
import { TaskPermissionRefusedError } from '#src/services/task-permission-ask/task-permission-errors.js';

const taskPermissionAskPropsSchema = z.object({
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the question and its withdrawal are published.'),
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

const askRequestSchema = z.object({
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  sessionId: z.string().min(1).describe('The task session that is asking.'),
  toolName: z.string().min(1).describe('The tool the session wants to run.'),
  input: z
    .record(z.string(), z.json())
    .describe('The input of the tool call, shown to the owner.'),
  toolUseId: z.string().min(1).describe('The tool call the question is for.'),
  expiresAt: z
    .date()
    .describe(
      'When the wait ends and the question expires. At most 16 minutes ahead.',
    ),
  links: z
    .custom<NonNullable<AgentQuestion['payload']['links']>>()
    .optional()
    .describe('Where the question comes from, given explicitly.'),
  cwd: z
    .string()
    .min(1)
    .optional()
    .describe('The working folder of the session. Defaults to this process.'),
  signal: z
    .instanceof(AbortSignal)
    .optional()
    .describe('Aborting it withdraws the question.'),
  onWaiting: z
    .custom<(questionId: string) => void | Promise<void>>()
    .optional()
    .describe('Called with the question ID once the question is written.'),
});

export type TaskPermissionAskRequest = z.input<typeof askRequestSchema>;

/** How a permission question ended. `message` is the owner's note on a denial. */
export interface TaskPermissionResult {
  decision: 'allow' | 'deny' | 'expired';
  questionId: string;
  message?: string | undefined;
}

/** Asks the owner, in Dash, whether a task session may run one tool call. */
export interface TaskPermissionAsker {
  ask(request: TaskPermissionAskRequest): Promise<TaskPermissionResult>;
}

/**
 * A `TaskPermissionAsker` on the session mailbox. It writes the same permission `agent.question`
 * the `PermissionRequest` hook writes, so Dash shows the same Allow/Deny card, and waits for the
 * answer until `expiresAt`. A call that expires or is aborted withdraws its question. Dash
 * refuses a permission question that expires more than 16 minutes after it is asked, so a longer
 * `expiresAt` is refused here, before anything is written.
 */
export class TaskPermissionAsk implements TaskPermissionAsker {
  private readonly writer: MailboxWriter;
  private readonly pollIntervalMs: number;
  private readonly closing: QuestionClosing;

  constructor(props: TaskPermissionAskProps = {}) {
    const valid = taskPermissionAskPropsSchema.parse(props);

    this.writer = valid.writer;
    this.pollIntervalMs = valid.pollIntervalMs;
    this.closing = new QuestionClosing({ writer: valid.writer });
  }

  async ask(request: TaskPermissionAskRequest): Promise<TaskPermissionResult> {
    const valid = askRequestSchema.parse(request);
    const now = new Date();
    const waitMs = valid.expiresAt.getTime() - now.getTime();

    if (waitMs > TaskPermissionAsk.MAX_LIFETIME_MS) {
      throw new TaskPermissionRefusedError({
        detail: `The question would expire in ${Math.round(waitMs / 1000)} seconds; Dash refuses a permission question that lives longer than ${TaskPermissionAsk.MAX_LIFETIME_MS / 1000} seconds.`,
      });
    }

    const call = toolCallInputSchema.parse(
      JSON.stringify({
        session_id: valid.sessionId,
        tool_name: valid.toolName,
        tool_input: valid.input,
        cwd: valid.cwd ?? process.cwd(),
      }),
    );
    const shown = PermissionCommandText.of(call);

    if (!shown.fits) {
      throw new TaskPermissionRefusedError({
        detail: `The input of ${valid.toolName} is too long to show the owner whole.`,
      });
    }

    const built = PermissionQuestion.build({
      call,
      command: shown.text,
      now,
      waitMs: Math.max(1, waitMs),
    });
    const question =
      valid.links === undefined
        ? built
        : TaskPermissionAsk.withLinks(built, valid.links);
    const mailbox = new SessionMailbox({
      root: valid.mailboxRoot,
      sessionId: valid.sessionId,
    });

    if (valid.links !== undefined) {
      agentQuestion.schema.parse(question);
    }

    await this.writer.publish({ mailbox, envelope: question });

    try {
      await valid.onWaiting?.(question.id);
    } catch (error) {
      await this.closing
        .withdraw({
          mailbox,
          questionId: question.id,
          sessionId: valid.sessionId,
          reason: 'agent',
        })
        .catch(() => undefined);
      throw error;
    }

    return this.settle({ valid, mailbox, questionId: question.id, waitMs });
  }

  private async settle(props: {
    valid: z.output<typeof askRequestSchema>;
    mailbox: SessionMailbox;
    questionId: string;
    waitMs: number;
  }): Promise<TaskPermissionResult> {
    const { valid, mailbox, questionId } = props;
    const outcome = await new MailboxAnswerWaiter({
      mailboxRoot: valid.mailboxRoot,
      sessionId: valid.sessionId,
      pollIntervalMs: this.pollIntervalMs,
    }).wait({
      questionId,
      timeoutMs: Math.max(0, props.waitMs),
      signal: valid.signal,
    });

    if (outcome.status === 'answered') {
      return { questionId, ...TaskPermissionAsk.decision(outcome.content) };
    }
    if (outcome.status === 'refused') {
      return {
        questionId,
        decision: 'deny',
        message: PermissionAnswerMapper.DEFAULT_DENY_MESSAGE,
      };
    }

    await this.closing.withdraw({
      mailbox,
      questionId,
      sessionId: valid.sessionId,
      reason: 'agent',
    });

    return outcome.status === 'timed-out'
      ? { questionId, decision: 'expired' }
      : { questionId, decision: 'deny', message: 'The task was stopped.' };
  }

  /** The longest a permission question may live, as Mission Control enforces it. */
  static readonly MAX_LIFETIME_MS = 16 * 60_000;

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
