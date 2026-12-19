import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';
import { AnsweredParts } from '#src/services/terminal-answers/answered-parts.js';
import {
  FileWithdrawnAsks,
  type WithdrawnAsks,
} from '#src/services/withdrawn-asks/withdrawn-asks.js';

const mailboxTerminalAnswersPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the owner’s answer is published.'),
});

export type MailboxTerminalAnswersProps = z.input<
  typeof mailboxTerminalAnswersPropsSchema
>;

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

/** One hook invocation, as the hook received it. */
export interface TerminalAnswerInvocation {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
}

/** Tells Dash what the owner chose in the terminal for a question Dash did not answer in time. */
export interface TerminalAnswers {
  /**
   * For the `PostToolUse` of an `AskUserQuestion` the hook withdrew from Dash: writes one
   * `agent.answer`, `answered` in the terminal, with the owner's choices, and forgets the withdrawn
   * ask. Any other call does nothing. True when an answer was written, so the caller starts the relay.
   */
  send(invocation: TerminalAnswerInvocation): Promise<boolean>;
}

/** `TerminalAnswers` that reads the withdrawn ask the router left in the state directory and writes the answer to the session's outbox. */
export class MailboxTerminalAnswers implements TerminalAnswers {
  private readonly config: HooksConfig;
  private readonly closing: QuestionClosing;
  private readonly withdrawnAsks: WithdrawnAsks;

  constructor(props: MailboxTerminalAnswersProps) {
    const valid = mailboxTerminalAnswersPropsSchema.parse(props);

    this.config = valid.config;
    this.closing = new QuestionClosing({ writer: valid.writer });
    this.withdrawnAsks = new FileWithdrawnAsks({ config: valid.config });
  }

  async send(invocation: TerminalAnswerInvocation): Promise<boolean> {
    if (
      invocation.command !== 'post-tool-use' ||
      invocation.harness !== 'claude-code'
    ) {
      return false;
    }

    const input = hookStdinSchema.safeParse(invocation.stdin.trim());
    if (
      !input.success ||
      input.data.toolName !== 'AskUserQuestion' ||
      input.data.toolUseId === undefined
    ) {
      return false;
    }

    const key = {
      sessionId: input.data.sessionId,
      toolUseId: input.data.toolUseId,
    };
    const withdrawn = await this.withdrawnAsks.find(key);
    if (withdrawn === undefined) {
      return false;
    }
    if (input.data.toolAnswers === undefined) {
      await this.withdrawnAsks.remove(key);
      return false;
    }

    await this.closing.answeredInTerminalWithChoices({
      questionId: withdrawn.questionId,
      sessionId: input.data.sessionId,
      mailbox: new SessionMailbox({
        root: this.config.mailboxRoot,
        sessionId: input.data.sessionId,
      }),
      answers: AnsweredParts.from(withdrawn.questions, input.data.toolAnswers),
    });
    await this.withdrawnAsks.remove(key);
    return true;
  }
}
