import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';
import { RefusalIssues } from '#src/services/question-refusals/refusal-issues.js';

const refusedQuestionSchema = z.object({
  kind: z.literal('agent.question'),
  id: z.uuid(),
  payload: z.object({ sessionId: z.string().min(1) }),
});

const mailboxQuestionRefusalsPropsSchema = z.object({
  mailboxRoot: z.string().startsWith('/'),
});

/** Tells the agent that is waiting on a question that it was refused, so the wait ends instead of running to its timeout. */
export interface QuestionRefusals {
  /** Writes the refusal into the inbox of the session whose outbox holds `file`, as the answer to the question `envelope` is. Does nothing when the reason is `id-in-use`: Mission Control says that when another key already holds the question's id, and since the relay and the bench daemon take over from each other under their own keys, the question may well be open in Needs you, so the agent must keep waiting. Does nothing when `envelope` is not an `agent.question` or its refusal cannot be a valid `agent.answer` (such as a session ID too long for one), so a malformed envelope never stops delivery, and never replaces an answer that is already there. */
  refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void>;
}

/** Writes a refusal as an `agent.answer` with outcome `refused` into the question's session mailbox. */
export class MailboxQuestionRefusals implements QuestionRefusals {
  private readonly mailboxRoot: string;

  constructor(props: z.input<typeof mailboxQuestionRefusalsPropsSchema>) {
    this.mailboxRoot =
      mailboxQuestionRefusalsPropsSchema.parse(props).mailboxRoot;
  }

  async refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void> {
    const question = refusedQuestionSchema.safeParse(props.envelope);
    if (!question.success || props.reason === 'id-in-use') {
      return;
    }

    const mailbox = new SessionMailbox({
      root: this.mailboxRoot,
      sessionId: path.basename(path.dirname(path.dirname(props.file))),
    });
    const answer = agentAnswer.schema.safeParse({
      schemaVersion: agentAnswer.version,
      kind: 'agent.answer',
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: question.data.id,
        sessionId: question.data.payload.sessionId,
        outcome: 'refused',
        answeredIn: 'dash',
        issues: RefusalIssues.of(props),
        answers: [],
      },
    });
    if (!answer.success) {
      return;
    }

    await InboxFile.writeOnce(
      mailbox.answerFile(question.data.id),
      JSON.stringify(answer.data),
    );
  }
}
