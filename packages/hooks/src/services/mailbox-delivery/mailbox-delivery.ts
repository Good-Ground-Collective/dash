import { readFile, rm } from 'node:fs/promises';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { OutboxSetAside } from '#src/services/mailbox-delivery/outbox-set-aside.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import {
  MailboxContentMissingError,
  MailboxEnvelopeRejectedError,
  MailboxRequestTooLargeError,
  OversizedMailboxFileError,
  UnreadableMailboxFileError,
} from '#src/errors.js';
import type { ArtifactUploader } from '#src/services/artifact-uploader/mailbox-artifact-uploader.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { QuestionArtifactMissingError } from '#src/services/mailbox-delivery/question-artifact-missing-error.js';
import {
  WaitingArtifacts,
  type WaitingEnvelope,
} from '#src/services/mailbox-delivery/waiting-artifacts.js';
import {
  MailboxQuestionRefusals,
  type QuestionRefusals,
} from '#src/services/question-refusals/question-refusals.js';
import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';
import { deliveredEnvelopeSchema } from '#src/services/open-questions/delivered-envelope.js';
import type { OpenQuestions } from '#src/services/open-questions/open-questions.js';

const mailboxDeliveryPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
  log: z.custom<HookLog>(),
  openQuestions: z.custom<OpenQuestions>(),
  uploader: z.custom<ArtifactUploader>(),
  batchSize: z.int().positive().max(100).default(100),
});

export type MailboxDeliveryProps = z.input<typeof mailboxDeliveryPropsSchema>;

/**
 * Sends every session's mailbox outbox files to Mission Control, up to 100 envelopes a request, and
 * deletes each file once Mission Control has answered for it: `created`, `duplicate` or `invalid`, the
 * last logged first. A file that isn't JSON, or can't be read for any reason but vanishing, is renamed
 * to a dot-file ending `.bad` and logged. A file that can't even be renamed is logged once and ignored
 * by this instance from then on, so a lasting fault can't keep the relay alive; the next relay process
 * tries it again. When Mission Control can't take a batch it throws and every file of that batch stays.
 * When it answers 413, the batch is sent again one envelope at a time, and an envelope it refuses even
 * alone is renamed aside and logged like an unreadable file, so the envelopes batched with it still go.
 * A taken `agent.question` opens its question and a taken `agent.answer` closes it, recorded before
 * the files are deleted so a crash in between sends the batch again and records it again.
 * Within a pass every `agent.artifact` envelope goes ahead of the other envelopes, whatever their file
 * names sort to, so a question is never posted before the artifact it names, even across batches.
 * Before a batch is posted, the content its `agent.artifact` envelopes name is uploaded (see
 * `ArtifactUploader`); an envelope whose content can't be uploaded is answered with a rejection in its
 * session's inbox and deleted. When Mission Control answers 409 for content or artifacts it lacks, it
 * throws after forgetting the hashes it was believed to hold, every file stays, and the next pass
 * checks and uploads again, unless the 409 names artifacts that no envelope waiting in the question's
 * session will supply: the `agent.question` files naming those are renamed aside and logged as
 * `QuestionArtifactMissingError`, and the rest of the batch is sent again. The same happens up front to
 * every waiting `agent.question` that names an artifact whose envelope was rejected locally, since that
 * artifact will never arrive and Mission Control would answer 409 for it on every pass.
 * An `agent.question` refused or set aside is answered in its inbox as `QuestionRefusals` says.
 */
export class MailboxDelivery {
  private readonly config: HooksConfig;
  private readonly mailbox: MissionControlMailbox;
  private readonly log: HookLog;
  private readonly openQuestions: OpenQuestions;
  private readonly uploader: ArtifactUploader;
  private readonly batchSize: number;
  private readonly refusals: QuestionRefusals;
  private readonly outbox: OutboxSetAside;

  constructor(props: MailboxDeliveryProps) {
    const valid = mailboxDeliveryPropsSchema.parse(props);

    this.config = valid.config;
    this.mailbox = valid.mailbox;
    this.log = valid.log;
    this.openQuestions = valid.openQuestions;
    this.uploader = valid.uploader;
    this.batchSize = valid.batchSize;
    this.outbox = new OutboxSetAside({ log: valid.log });
    this.refusals = new MailboxQuestionRefusals({
      mailboxRoot: valid.config.mailboxRoot,
    });
  }

  /** Delivers everything currently waiting; `true` when it sent or set aside any file. Throws when Mission Control can't take a batch. */
  async deliverAll(): Promise<boolean> {
    const { waiting: unordered, setAside } = await this.readWaiting();
    const waiting = WaitingArtifacts.suppliersFirst(unordered);

    let progressed = setAside > 0;
    const handled: string[] = [];
    const artifacts = new WaitingArtifacts(waiting);
    for (let from = 0; from < waiting.length; from += this.batchSize) {
      const batch = waiting.slice(from, from + this.batchSize);
      const rejected = await this.uploader.prepare(batch);
      for (const entry of batch.filter(({ file }) => rejected.has(file))) {
        artifacts.reject(entry);
      }
      const sendable: WaitingEnvelope[] = [];
      for (const entry of batch.filter(({ file }) => !rejected.has(file))) {
        const ids = artifacts.rejectedNamedBy(entry);
        if (ids.length > 0) {
          await this.setAsideQuestion(entry, ids);
        } else {
          sendable.push(entry);
        }
      }

      if (sendable.length > 0) {
        await this.sendBatch(sendable, artifacts);
      }
      handled.push(...batch.map(({ file }) => file));
      progressed = true;
    }
    await this.sweepContent(handled);
    return progressed;
  }

  /** Whether any envelope file is waiting in any session's outbox, or any artifact content is waiting to upload. */
  async hasUndelivered(): Promise<boolean> {
    return (
      (await this.waitingFiles()).length > 0 ||
      (await this.uploader.hasWaiting())
    );
  }

  /** Content whose envelopes are gone is deleted; failing to is logged and never holds up delivery. */
  private async sweepContent(files: string[]): Promise<void> {
    try {
      await this.uploader.sweep(files);
    } catch (cause) {
      this.log.failure({ event: 'relay', cause, now: new Date() });
    }
  }

  private async waitingFiles(): Promise<string[]> {
    return (await MailboxOutbox.waiting(this.config.mailboxRoot)).filter(
      (file) => !this.outbox.isStuck(file),
    );
  }

  private async readWaiting(): Promise<{
    waiting: WaitingEnvelope[];
    setAside: number;
  }> {
    const waiting: WaitingEnvelope[] = [];
    let setAside = 0;

    for (const file of await this.waitingFiles()) {
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch (cause) {
        if (
          cause instanceof Error &&
          'code' in cause &&
          cause.code === 'ENOENT'
        ) {
          continue;
        }
        if (
          await this.outbox.setAside(
            file,
            (movedTo) =>
              new UnreadableMailboxFileError({
                file,
                movedTo,
                reason: String(cause),
              }),
          )
        ) {
          setAside += 1;
        }
        continue;
      }
      const parsed = jsonLineSchema.safeParse(text);
      if (parsed.success) {
        waiting.push({ file, envelope: parsed.data });
      } else if (
        await this.outbox.setAside(
          file,
          (movedTo) => new UnreadableMailboxFileError({ file, movedTo }),
        )
      ) {
        setAside += 1;
      }
    }

    return { waiting, setAside };
  }

  private async setAsideQuestion(
    entry: WaitingEnvelope,
    artifactIds: string[],
  ): Promise<void> {
    const { file } = entry;
    await this.refuseThenSetAside({
      entry,
      reason: 'artifact-missing',
      issues: WaitingArtifacts.missingIssues(entry, artifactIds),
      describe: (movedTo) =>
        new QuestionArtifactMissingError({ file, movedTo, artifactIds }),
    });
  }

  /** Tells the question's agent it was refused, then sets the file aside. A refusal that cannot be written leaves the file in the outbox. */
  private async refuseThenSetAside(props: {
    entry: WaitingEnvelope;
    reason: string;
    issues: QuestionIssue[];
    describe: (movedTo: string) => Error;
  }): Promise<void> {
    const written = await this.tryRefuse({ ...props, ...props.entry });
    if (written) {
      await this.outbox.setAside(props.entry.file, props.describe);
    }
  }

  /** Writes the refusal and answers whether it is written. One that cannot be written is logged and leaves only that file in the outbox, to be tried again on the next pass, so one session's unwritable inbox never holds up the others. */
  private async tryRefuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<boolean> {
    try {
      await this.refusals.refuse(props);
      return true;
    } catch (cause) {
      this.log.failure({ event: 'relay', cause, now: new Date() });
      return false;
    }
  }

  private async sendBatch(
    batch: WaitingEnvelope[],
    artifacts: WaitingArtifacts,
  ): Promise<void> {
    try {
      await this.sendWhole(batch);
    } catch (cause) {
      if (cause instanceof MailboxContentMissingError) {
        await this.uploader.forget(cause.hashes);
        const remaining: WaitingEnvelope[] = [];
        let strandedAny = false;
        for (const entry of batch) {
          const ids = artifacts.unsuppliedNamedBy(entry, cause.artifactIds);
          if (ids.length > 0) {
            await this.setAsideQuestion(entry, ids);
            strandedAny = true;
          } else {
            remaining.push(entry);
          }
        }
        if (strandedAny) {
          if (remaining.length > 0) {
            await this.sendBatch(remaining, artifacts);
          }
          return;
        }
        if (batch.length > 1) {
          await this.sendEach(batch, artifacts);
          return;
        }
      }
      if (!(cause instanceof MailboxRequestTooLargeError)) {
        throw cause;
      }
      const [only] = batch;
      if (batch.length === 1 && only !== undefined) {
        await this.refuseThenSetAside({
          entry: only,
          reason: 'too-large',
          issues: [],
          describe: (movedTo) =>
            new OversizedMailboxFileError({ file: only.file, movedTo }),
        });
        return;
      }
      for (const envelope of batch) {
        await this.sendBatch([envelope], artifacts);
      }
    }
  }

  /** Sends a batch Mission Control answered 409 one envelope at a time, as the bench daemon does: what gets through is delivered, what still answers 409 keeps its file, and that 409 is thrown only after the last envelope so the pass backs off and retries it. */
  private async sendEach(
    batch: WaitingEnvelope[],
    artifacts: WaitingArtifacts,
  ): Promise<void> {
    let kept: MailboxContentMissingError | undefined;
    for (const envelope of batch) {
      try {
        await this.sendBatch([envelope], artifacts);
      } catch (cause) {
        if (!(cause instanceof MailboxContentMissingError)) {
          throw cause;
        }
        kept ??= cause;
      }
    }
    if (kept !== undefined) {
      throw kept;
    }
  }

  private async sendWhole(batch: WaitingEnvelope[]): Promise<void> {
    const results = await this.mailbox.send(
      batch.map(({ envelope }) => envelope),
    );

    for (const [index, result] of results.entries()) {
      const delivered = deliveredEnvelopeSchema.safeParse(
        batch[index]?.envelope,
      );
      if (result.outcome !== 'invalid' && delivered.success) {
        this.openQuestions.noteDelivered(delivered.data);
      }
    }
    await this.openQuestions.save();

    for (const [index, result] of results.entries()) {
      const file = batch[index]?.file ?? '';
      if (result.outcome === 'invalid') {
        this.log.failure({
          event: 'relay',
          cause: new MailboxEnvelopeRejectedError({ file, ...result }),
          now: new Date(),
        });
        const envelope = batch[index]?.envelope;
        if (!(await this.tryRefuse({ file, envelope, ...result }))) {
          continue;
        }
      }
      await rm(file, { force: true });
    }
  }
}
