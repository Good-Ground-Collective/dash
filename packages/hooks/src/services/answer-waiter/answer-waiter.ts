import { readdir, readFile } from 'node:fs/promises';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';

const answerWaiterPropsSchema = z.object({
  mailboxRoot: z.string().startsWith('/'),
  sessionId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The asking session. Without it the answer is looked for in every session's inbox.",
    ),
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often to look when the file-system watch reports nothing, since a watch can miss events.',
    ),
});

export type AnswerWaiterProps = z.input<typeof answerWaiterPropsSchema>;

/** Waits for the answer to a question to appear in a session's inbox. A file that is a refusal of the question ends the wait as `refused`. */
export interface AnswerWaiter {
  wait(props: {
    questionId: string;
    timeoutMs?: number | undefined;
    signal?: AbortSignal | undefined;
  }): Promise<AnswerOutcome>;
}

/**
 * An `AnswerWaiter` that watches the mailbox root and re-checks every poll interval. It answers at
 * once when the file already exists and never deletes the file: `get_answer` reads it again, so an
 * answer stays until the hooks remove the session's mailbox folder after 7 days without changes.
 */
export class MailboxAnswerWaiter implements AnswerWaiter {
  private readonly mailboxRoot: string;
  private readonly sessionId: string | undefined;
  private readonly pollIntervalMs: number;

  constructor(props: AnswerWaiterProps) {
    const valid = answerWaiterPropsSchema.parse(props);

    this.mailboxRoot = valid.mailboxRoot;
    this.sessionId = valid.sessionId;
    this.pollIntervalMs = valid.pollIntervalMs;
  }

  async wait(props: {
    questionId: string;
    timeoutMs?: number | undefined;
    signal?: AbortSignal | undefined;
  }): Promise<AnswerOutcome> {
    const deadline =
      props.timeoutMs === undefined
        ? Number.POSITIVE_INFINITY
        : Date.now() + props.timeoutMs;
    const changes = new MailboxChanges(this.mailboxRoot);

    try {
      for (;;) {
        const found = await this.find(props.questionId);
        if (found !== undefined) {
          return this.outcomeOf(props.questionId, found);
        }
        if (props.signal?.aborted === true) {
          return { status: 'cancelled' };
        }

        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          return { status: 'timed-out' };
        }

        await changes.next({
          withinMs: Math.min(this.pollIntervalMs, remaining),
          signal: props.signal,
        });
      }
    } finally {
      changes.close();
    }
  }

  private outcomeOf(
    questionId: string,
    found: { file: string; content: string },
  ): AnswerOutcome {
    const answer = jsonLineSchema
      .pipe(agentAnswer.schema)
      .safeParse(found.content);

    return answer.success &&
      answer.data.payload.questionId === questionId &&
      answer.data.payload.outcome === 'refused'
      ? {
          status: 'refused',
          ...found,
          issues: answer.data.payload.issues ?? [],
        }
      : { status: 'answered', ...found };
  }

  private async find(
    questionId: string,
  ): Promise<{ file: string; content: string } | undefined> {
    for (const file of await this.candidateFiles(questionId)) {
      try {
        return { file, content: await readFile(file, 'utf8') };
      } catch (cause) {
        if (!(
          cause instanceof Error &&
          'code' in cause &&
          cause.code === 'ENOENT'
        )) {
          throw cause;
        }
      }
    }

    return undefined;
  }

  private async candidateFiles(questionId: string): Promise<string[]> {
    if (this.sessionId !== undefined) {
      return [this.mailbox(this.sessionId).answerFile(questionId)];
    }

    const sessions = await readdir(this.mailboxRoot).catch(() => []);

    return sessions.map((stem) => this.mailbox(stem).answerFile(questionId));
  }

  private mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({ root: this.mailboxRoot, sessionId });
  }
}
