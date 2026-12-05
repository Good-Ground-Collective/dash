import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { AnswerSessionGoneError, InvalidAnswerError } from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { PendingAnswer } from '#src/services/mission-control-mailbox/answer-exchange.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import type { OpenQuestions } from '#src/services/open-questions/open-questions.js';

const ackBatchSize = 100;

const answerPollerPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
  openQuestions: z.custom<OpenQuestions>(),
  log: z.custom<HookLog>(),
});

export type AnswerPollerProps = z.input<typeof answerPollerPropsSchema>;

/** Brings the answers given in Dash to the agents that asked. */
export interface AnswerPoller {
  /** Fetches, writes and acknowledges the answers waiting; `true` when it handled any. Throws when Mission Control can't be reached or refuses the key. */
  pollOnce(): Promise<boolean>;
}

/**
 * An `AnswerPoller` that writes each answer to `<session>/inbox/<questionId>.answer.json`, the file
 * `dash-hooks await` reads: built under a dot-name with mode 0600, then renamed into place. Mission
 * Control hands answers over at least once, so an answer handed over again after a crash between
 * its write and its acknowledgement finds its file already there and is just acknowledged, or is
 * written again, identically, if the agent has already read and deleted it. Acknowledgement waits
 * for the rename: the question moves to the pending-acknowledgement set, saved before the call, and
 * leaves it once Mission Control confirms or already knew the id, so an acknowledgement whose reply
 * was lost is repeated on every poll, without waiting for another answer. An answer for a session
 * whose folder is gone (does not exist) is logged and acknowledged; one that is not a valid `agent.answer` is logged and, when it names its question, acknowledged too, so it
 * can't block the answers behind it. A file that can't be written, or a session folder or
 * existing answer file that can't be checked for any reason but not existing, is logged and left
 * unacknowledged for the next poll. The answer's content is data and is never interpreted.
 */
export class MailboxAnswerPoller implements AnswerPoller {
  private readonly config: HooksConfig;
  private readonly mailbox: MissionControlMailbox;
  private readonly openQuestions: OpenQuestions;
  private readonly log: HookLog;

  constructor(props: AnswerPollerProps) {
    const valid = answerPollerPropsSchema.parse(props);

    this.config = valid.config;
    this.mailbox = valid.mailbox;
    this.openQuestions = valid.openQuestions;
    this.log = valid.log;
  }

  async pollOnce(): Promise<boolean> {
    const retried = await this.acknowledgePending();

    const answers = await this.mailbox.fetchAnswers();
    if (answers.length === 0) {
      return retried;
    }

    for (const answer of answers) {
      const questionId = await this.settle(answer);
      if (questionId !== undefined) {
        this.openQuestions.moveToPendingAck(questionId);
      }
    }
    await this.openQuestions.save();
    await this.acknowledgePending();
    return true;
  }

  /** Sends every owed acknowledgement, 100 at a time; whatever Mission Control confirms or already knew is forgotten. `true` when any was owed. */
  private async acknowledgePending(): Promise<boolean> {
    const owed = this.openQuestions.pendingAckIds;
    for (let start = 0; start < owed.length; start += ackBatchSize) {
      const { delivered, ignoredIds } = await this.mailbox.ackAnswers(
        owed.slice(start, start + ackBatchSize),
      );
      this.openQuestions.dropPendingAck([...delivered, ...ignoredIds]);
      await this.openQuestions.save();
    }
    return owed.length > 0;
  }

  private async settle(pending: PendingAnswer): Promise<string | undefined> {
    if (pending.status === 'invalid') {
      this.fail(
        new InvalidAnswerError({
          questionId: pending.questionId,
          issues: pending.issues,
        }),
      );
      return pending.questionId;
    }

    const { questionId, sessionId } = pending.answer.payload;
    const mailbox = new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
    try {
      if (!(await MailboxAnswerPoller.exists(mailbox.sessionDirectory))) {
        this.fail(new AnswerSessionGoneError({ questionId, sessionId }));
        return questionId;
      }
      await MailboxAnswerPoller.writeOnce(
        mailbox.answerFile(questionId),
        JSON.stringify(pending.answer),
      );
    } catch (cause) {
      this.fail(cause);
      return undefined;
    }
    return questionId;
  }

  private fail(cause: unknown): void {
    this.log.failure({ event: 'relay', cause, now: new Date() });
  }

  private static async writeOnce(
    answerFile: string,
    content: string,
  ): Promise<void> {
    if (await MailboxAnswerPoller.exists(answerFile)) {
      return;
    }
    const temporary = path.join(
      path.dirname(answerFile),
      `.${path.basename(answerFile)}.${process.pid}.tmp`,
    );

    await mkdir(path.dirname(answerFile), { recursive: true });
    try {
      await writeFile(temporary, content, { mode: 0o600 });
      await rename(temporary, answerFile);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }

  /** `false` only when nothing is there (ENOENT, or ENOTDIR for a path through a non-folder); any other failure to look is thrown, never read as absent or present. */
  private static async exists(target: string): Promise<boolean> {
    return stat(target).then(
      () => true,
      (cause: unknown) => {
        const code =
          cause instanceof Error && 'code' in cause ? cause.code : '';
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          return false;
        }
        throw cause;
      },
    );
  }
}
