import { randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  type AgentArtifact,
  agentArtifact,
  artifactStatus,
  type ArtifactStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { ArtifactRejectedError } from '#src/errors.js';
import { ArtifactContentCheck } from '#src/services/artifact-publisher/artifact-content-check.js';
import { SessionArtifactContent } from '#src/services/artifact-uploader/session-artifact-content.js';
import { type ConfirmedArtifacts } from '#src/services/confirmed-artifacts/confirmed-artifacts.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import { MissionControlArtifacts } from '#src/services/mission-control-artifacts/mission-control-artifacts.js';

const mailboxArtifactUploaderPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  artifacts: z.instanceof(MissionControlArtifacts),
  confirmed: z.custom<ConfirmedArtifacts>(),
  log: z.custom<HookLog>(),
});

export type MailboxArtifactUploaderProps = z.input<
  typeof mailboxArtifactUploaderPropsSchema
>;

type Problem = ArtifactStatus['payload']['problems'][number];

const problemCodeByIssue = {
  'too-large': 'too-large',
  'hash-mismatch': 'hash-mismatch',
  'unsupported-media-type': 'unsupported-kind',
} as const satisfies Record<string, Problem['code']>;

/** An `agent.artifact` envelope waiting in an outbox. */
export interface WaitingArtifactEnvelope {
  file: string;
  envelope: unknown;
}

/** Gets the content artifact envelopes name to Mission Control before the envelopes are posted, and tidies it afterwards. */
export interface ArtifactUploader {
  /**
   * Uploads whatever content the batch's `agent.artifact` envelopes name that Mission Control lacks. An
   * envelope whose content is missing locally or refused is answered with an `artifact.status` in its
   * session's inbox and deleted; the files of those envelopes come back. Throws when Mission Control can't
   * be reached or refuses the key, and then every file stays.
   */
  prepare(batch: WaitingArtifactEnvelope[]): Promise<ReadonlySet<string>>;
  /** Forgets that Mission Control holds this content, because it said it does not. */
  forget(hashes: readonly string[]): Promise<void>;
  /** Deletes the content of these envelope files' sessions that no waiting envelope names. */
  sweep(files: readonly string[]): Promise<void>;
  /** Whether any content is waiting to be uploaded. */
  hasWaiting(): Promise<boolean>;
}

/**
 * An `ArtifactUploader` for the relay. For each variant of each `agent.artifact` it skips content already
 * confirmed, otherwise asks with `HEAD` and uploads `<session>/artifacts/<sha256>` with `PUT`, remembering
 * what Mission Control holds in the relay's state folder. A refused upload becomes the matching
 * `artifact.status` rejection, as is a 413; content missing locally, or whose size is not the envelope's `bytes`, becomes `hash-mismatch`, since nothing hashes to it, and a file over the 2 MiB cap is `too-large` without any request being sent.
 * Content is deleted after a batch once no envelope waiting in that session names it (and Mission Control
 * holds it, or it has sat unclaimed past the grace period), or at once for content of a rejected envelope.
 */
export class MailboxArtifactUploader implements ArtifactUploader {
  private readonly config: HooksConfig;
  private readonly artifacts: MissionControlArtifacts;
  private readonly confirmed: ConfirmedArtifacts;
  private readonly log: HookLog;

  constructor(props: MailboxArtifactUploaderProps) {
    const valid = mailboxArtifactUploaderPropsSchema.parse(props);

    this.config = valid.config;
    this.artifacts = valid.artifacts;
    this.confirmed = valid.confirmed;
    this.log = valid.log;
  }

  async prepare(
    batch: WaitingArtifactEnvelope[],
  ): Promise<ReadonlySet<string>> {
    const rejected = new Set<string>();
    const outcomes = new Map<string, Problem | undefined>();
    const artifacts = batch.flatMap(({ file, envelope }) => {
      const parsed = agentArtifact.schema.safeParse(envelope);
      return parsed.success ? [{ file, artifact: parsed.data }] : [];
    });
    if (artifacts.length === 0) {
      return rejected;
    }

    await this.confirmed.load();
    try {
      for (const { file, artifact } of artifacts) {
        const sessionDirectory = path.dirname(path.dirname(file));
        const problem = await this.ensureContent({
          artifact,
          sessionDirectory,
          outcomes,
        });
        if (problem !== undefined) {
          await this.reject({ file, artifact, sessionDirectory, problem });
          rejected.add(file);
        }
      }
    } finally {
      await this.confirmed.save();
    }
    return rejected;
  }

  async forget(hashes: readonly string[]): Promise<void> {
    await this.confirmed.load();
    this.confirmed.forget(hashes);
    await this.confirmed.save();
  }

  async sweep(files: readonly string[]): Promise<void> {
    await this.confirmed.load();
    const sessions = new Set(
      files.map((file) => path.dirname(path.dirname(file))),
    );
    for (const sessionDirectory of sessions) {
      await SessionArtifactContent.sweep({
        sessionDirectory,
        isConfirmed: (sha256) => this.confirmed.has(sha256),
      });
    }
  }

  async hasWaiting(): Promise<boolean> {
    await this.confirmed.load();
    return SessionArtifactContent.anyWaiting({
      root: this.config.mailboxRoot,
      isConfirmed: (sha256) => this.confirmed.has(sha256),
    });
  }

  /** The first problem with the artifact's content, or `undefined` once every variant is held by Mission Control. */
  private async ensureContent(props: {
    artifact: AgentArtifact;
    sessionDirectory: string;
    outcomes: Map<string, Problem | undefined>;
  }): Promise<Problem | undefined> {
    const { artifact, sessionDirectory, outcomes } = props;

    for (const { content } of artifact.payload.variants) {
      const key = `${sessionDirectory}\0${content.sha256}`;
      if (!outcomes.has(key)) {
        outcomes.set(key, await this.upload(sessionDirectory, content));
      }
      const problem = outcomes.get(key);
      if (problem !== undefined) {
        return problem;
      }
    }
    return undefined;
  }

  private async upload(
    sessionDirectory: string,
    content: AgentArtifact['payload']['variants'][number]['content'],
  ): Promise<Problem | undefined> {
    const { sha256, mediaType } = content;
    if (this.confirmed.has(sha256) || (await this.artifacts.holds(sha256))) {
      this.confirmed.add(sha256);
      return undefined;
    }

    const file = this.mailbox(sessionDirectory).artifactFile(sha256);
    const info = await stat(file).catch(
      MailboxArtifactUploader.missingAsUndefined,
    );
    if (info === undefined || !info.isFile()) {
      return {
        code: 'hash-mismatch',
        message: `The content file ${sha256} is not in the session's artifacts folder, so nothing could be uploaded for it.`,
      };
    }
    if (info.size > ArtifactContentCheck.MAX_BYTES) {
      return {
        code: 'too-large',
        message: `The content file ${sha256} is ${info.size} bytes; Mission Control accepts at most ${ArtifactContentCheck.MAX_BYTES}.`,
      };
    }
    if (info.size !== content.bytes) {
      return {
        code: 'hash-mismatch',
        message: `The content file ${sha256} is ${info.size} bytes but the envelope says ${content.bytes}.`,
      };
    }

    const bytes = await readFile(file).catch(
      MailboxArtifactUploader.missingAsUndefined,
    );
    if (bytes?.byteLength !== content.bytes) {
      return {
        code: 'hash-mismatch',
        message: `The content file ${sha256} changed while it was read, so nothing could be uploaded for it.`,
      };
    }

    const result = await this.artifacts.upload({ sha256, mediaType, bytes });
    if (result.outcome === 'stored') {
      this.confirmed.add(sha256);
      return undefined;
    }
    return {
      code: problemCodeByIssue[result.issue],
      message: result.message.slice(0, 500) || result.issue,
    };
  }

  /** Writes the rejection into the session's inbox, then deletes the envelope and any content no other envelope needs. */
  private async reject(props: {
    file: string;
    artifact: AgentArtifact;
    sessionDirectory: string;
    problem: Problem;
  }): Promise<void> {
    const { file, artifact, sessionDirectory, problem } = props;
    const { sessionId, artifactId, version, variants } = artifact.payload;
    const status = artifactStatus.schema.parse({
      schemaVersion: '1.0',
      kind: 'artifact.status',
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        sessionId,
        artifactId,
        artifactVersion: version,
        state: 'rejected',
        problems: [problem],
      },
    });

    const mailbox = this.mailbox(sessionDirectory);
    await InboxFile.replace(
      mailbox.statusFile(artifactId, version),
      JSON.stringify(status),
    );
    await rm(file, { force: true });
    this.log.failure({
      event: 'relay',
      cause: new ArtifactRejectedError({
        file,
        code: problem.code,
        message: problem.message,
      }),
      now: new Date(),
    });
    await SessionArtifactContent.sweep({
      sessionDirectory,
      isConfirmed: (sha256) => this.confirmed.has(sha256),
      discard: new Set(variants.map(({ content }) => content.sha256)),
    });
  }

  /** The mailbox of the session folder, whatever the envelope's own session id says. */
  private mailbox(sessionDirectory: string): SessionMailbox {
    return new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId: path.basename(sessionDirectory),
    });
  }

  private static missingAsUndefined(cause: unknown): undefined {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      return undefined;
    }
    throw cause;
  }
}
