import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { InboxFile } from '#src/services/inbox-file/inbox-file.js';

const refusedQuestionSchema = z.object({
  kind: z.literal('agent.question'),
  id: z.uuid(),
  payload: z.object({ sessionId: z.string().min(1) }),
});

const mailboxQuestionRefusalsPropsSchema = z.object({
  mailboxRoot: z.string().startsWith('/'),
});

const maxIssues = 50;

/** One problem found with a question, as an `agent.answer` carries it. */
export interface QuestionIssue {
  path: string;
  message: string;
}

/** Tells the agent that is waiting on a question that it was refused, so the wait ends instead of running to its timeout. */
export interface QuestionRefusals {
  /** Writes the refusal into the inbox of the session whose outbox holds `file`, as the answer to the question `envelope` is. Does nothing when `envelope` is not an `agent.question`, and never replaces an answer that is already there. */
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
    if (!question.success) {
      return;
    }

    const mailbox = new SessionMailbox({
      root: this.mailboxRoot,
      sessionId: path.basename(path.dirname(path.dirname(props.file))),
    });
    const answer = agentAnswer.schema.parse({
      schemaVersion: agentAnswer.version,
      kind: 'agent.answer',
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: question.data.id,
        sessionId: question.data.payload.sessionId,
        outcome: 'refused',
        answeredIn: 'dash',
        issues: QuestionRefusal.issuesOf(props),
        answers: [],
      },
    });

    await InboxFile.writeOnce(
      mailbox.answerFile(question.data.id),
      JSON.stringify(answer),
    );
  }
}

/** Shapes what Mission Control said into the `issues` of a refusal. */
class QuestionRefusal {
  /** The issues Mission Control named, within the schema limits. When it named none, one issue with an empty path whose message is the reason code, so a reader can still say why. */
  static issuesOf(props: {
    reason: string;
    issues: QuestionIssue[];
  }): QuestionIssue[] {
    const named =
      props.issues.length > 0
        ? props.issues
        : [{ path: '', message: props.reason || 'refused' }];

    return named.slice(0, maxIssues).map((issue) => ({
      path: issue.path.slice(0, 500),
      message: issue.message.slice(0, 500),
    }));
  }
}
