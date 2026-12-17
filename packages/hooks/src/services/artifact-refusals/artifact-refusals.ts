import { rm } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';
import { RefusalIssues } from '#src/services/question-refusals/refusal-issues.js';

const refusedArtifactSchema = z.object({
  kind: z.literal('agent.artifact'),
  payload: z.object({
    artifactId: z.uuid(),
    version: z.int().min(1).max(999),
  }),
});

const mailboxArtifactRefusalsPropsSchema = z.object({
  mailboxRoot: z.string().startsWith('/'),
  log: z.custom<HookLog>(),
});

/** Leaves the reason Mission Control refused an artifact where the one who published it can read it. A refused artifact never gets an `artifact.status`, so without the record nothing would say why. */
export interface ArtifactRefusals {
  /**
   * Writes `{ artifactId, version, reason, issues }` to the refusal record of the artifact version `envelope` is, in the
   * `artifacts/` folder of the session whose outbox holds `file`, replacing the record of an earlier refusal of the same version.
   * Writes nothing when `envelope` is not an `agent.artifact` whose id and version can name a record.
   */
  refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void>;
  /** Deletes the refusal record of the artifact version `envelope` is, because Mission Control has now taken that version, so a corrected, republished version is not left with a refusal. Does nothing when there is none. A record that can't be deleted is logged and never holds up delivery. */
  forget(props: { file: string; envelope: unknown }): Promise<void>;
}

/** Writes a refusal record into the artifact's session mailbox. */
export class MailboxArtifactRefusals implements ArtifactRefusals {
  private readonly mailboxRoot: string;
  private readonly log: HookLog;

  constructor(props: z.input<typeof mailboxArtifactRefusalsPropsSchema>) {
    const valid = mailboxArtifactRefusalsPropsSchema.parse(props);

    this.mailboxRoot = valid.mailboxRoot;
    this.log = valid.log;
  }

  async refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void> {
    const artifact = refusedArtifactSchema.safeParse(props.envelope);
    if (!artifact.success) {
      return;
    }
    const { artifactId, version } = artifact.data.payload;

    await InboxFile.replace(
      this.recordOf(props.file, artifact.data.payload),
      JSON.stringify({
        artifactId,
        version,
        reason: props.reason || 'refused',
        issues: RefusalIssues.of(props),
      }),
    );
  }

  async forget(props: { file: string; envelope: unknown }): Promise<void> {
    const artifact = refusedArtifactSchema.safeParse(props.envelope);
    if (!artifact.success) {
      return;
    }
    try {
      await rm(this.recordOf(props.file, artifact.data.payload), {
        force: true,
      });
    } catch (cause) {
      this.log.failure({ event: 'relay', cause, now: new Date() });
    }
  }

  private recordOf(
    file: string,
    payload: { artifactId: string; version: number },
  ): string {
    return new SessionMailbox({
      root: this.mailboxRoot,
      sessionId: path.basename(path.dirname(path.dirname(file))),
    }).refusedArtifactFile(payload.artifactId, payload.version);
  }
}
