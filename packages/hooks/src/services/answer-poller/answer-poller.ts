import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import {
  InboxSessionGoneError,
  InvalidInboxItemError,
  UnexpectedInboxFileError,
} from '#src/errors.js';
import { InboxItemFile } from '#src/services/answer-poller/inbox-item-file.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import type { PendingInboxItem } from '#src/services/mission-control-mailbox/inbox-exchange.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import type { OpenQuestions } from '#src/services/open-questions/open-questions.js';
import { VerdictKey } from '#src/services/open-questions/verdict-key.js';

const ackBatchSize = 100;

const answerPollerPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
  openQuestions: z.custom<OpenQuestions>(),
  log: z.custom<HookLog>(),
});

export type AnswerPollerProps = z.input<typeof answerPollerPropsSchema>;

/** Brings what Dash has for the agents (answers, artifact verdicts and comments) to them. */
export interface AnswerPoller {
  /** Fetches, writes and acknowledges the inbox items waiting; `true` when it handled any. Throws when Mission Control can't be reached or refuses the key. */
  pollOnce(): Promise<boolean>;
}

/**
 * An `AnswerPoller` that reads Mission Control's inbox feed and writes each item to `inbox/<fileName>` in
 * its session's mailbox folder: `<questionId>.answer.json`, the file `dash-hooks await` reads,
 * `<artifactId>.v<version>.status.json` or `<commentId>.comment.json`. Each file is built under a dot-name
 * with mode 0600, then renamed into place. The feed hands items over at least once, so an answer or comment
 * handed over again after a crash between its write and its acknowledgement finds its file already there
 * and is just acknowledged, or is written again, identically, if the agent has already read and deleted it;
 * a verdict replaces the file of an earlier verdict on the same version. Acknowledgement waits for the
 * rename: the id (an answer's question id, any other item's envelope id) moves to the pending-acknowledgement
 * set, saved before the call, and leaves it once Mission Control confirms or already knew the id, so an
 * acknowledgement whose reply was lost is repeated on every poll, without waiting for another item. An item
 * for a session whose folder is gone, or whose file name or session does not fit its envelope, is logged
 * and skipped, not written, and acknowledged so it can't block the items behind it; one that is not a valid
 * item is logged and, when it names its id, acknowledged too. A file that can't be written, or a session
 * folder or existing file that can't be checked for any reason but not existing, is logged and left
 * unacknowledged for the next poll. The item's content is data and is never interpreted. A verdict
 * that has been handled, also one skipped because its session folder is gone, ends the wait for it
 * (see `OpenQuestions`).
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

    const items = await this.mailbox.fetchInbox();
    if (items.length === 0) {
      return retried;
    }

    for (const item of items) {
      const ackId = await this.settle(item);
      if (ackId !== undefined) {
        this.openQuestions.moveToPendingAck(ackId);
        this.endVerdictWait(item);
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
      const { delivered, ignoredIds } = await this.mailbox.ackInbox(
        owed.slice(start, start + ackBatchSize),
      );
      this.openQuestions.dropPendingAck([...delivered, ...ignoredIds]);
      await this.openQuestions.save();
    }
    return owed.length > 0;
  }

  /** A verdict that has been handled, also one for a session whose folder is gone, ends the wait for it. */
  private endVerdictWait(item: PendingInboxItem): void {
    const key =
      item.status === 'valid'
        ? VerdictKey.ofStatusFile(item.fileName)
        : undefined;

    if (key !== undefined) {
      this.openQuestions.verdictArrived(key);
    }
  }

  private fail(cause: unknown): void {
    this.log.failure({ event: 'relay', cause, now: new Date() });
  }

  /** The id to acknowledge, or `undefined` when the item must come back on the next poll. */
  private async settle(pending: PendingInboxItem): Promise<string | undefined> {
    if (pending.status === 'invalid') {
      this.fail(
        new InvalidInboxItemError({
          ackId: pending.ackId,
          issues: pending.issues,
        }),
      );
      return pending.ackId;
    }

    const { ackId, fileName, sessionId, envelope } = pending;
    let mailbox: SessionMailbox;
    let file: string;
    try {
      mailbox = new SessionMailbox({
        root: this.config.mailboxRoot,
        sessionId,
      });
      file = InboxItemFile.locate(mailbox, pending);
    } catch (cause) {
      this.fail(
        new UnexpectedInboxFileError({
          fileName,
          sessionId,
          detail:
            cause instanceof Error
              ? cause.message
              : 'it does not fit its envelope',
        }),
      );
      return ackId;
    }

    try {
      if (!(await InboxFile.exists(mailbox.sessionDirectory))) {
        this.fail(new InboxSessionGoneError({ fileName, sessionId }));
        return ackId;
      }
      await InboxItemFile.write(file, envelope);
    } catch (cause) {
      this.fail(cause);
      return undefined;
    }
    return ackId;
  }
}
