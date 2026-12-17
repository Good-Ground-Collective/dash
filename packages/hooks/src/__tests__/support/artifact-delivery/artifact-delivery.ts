import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import type { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import type { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { MailboxArtifactUploader } from '#src/services/artifact-uploader/mailbox-artifact-uploader.js';
import { FileConfirmedArtifacts } from '#src/services/confirmed-artifacts/confirmed-artifacts.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxDelivery } from '#src/services/mailbox-delivery/mailbox-delivery.js';
import { MissionControlArtifacts } from '#src/services/mission-control-artifacts/mission-control-artifacts.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';

/** Artifact envelopes and content in a scratch mailbox, and an uploader pointed at the fake ingest. */
export class ArtifactDelivery {
  static readonly SESSION = 'session-a';
  static readonly ARTIFACT = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01';

  static readonly FIRST_ENVELOPE = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c01';
  static readonly SECOND_ENVELOPE = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c02';

  private static readonly SIZES = new Map<string, number>();

  /** A delivery of the scratch state's mailboxes to the fake ingest, with the real uploader. */
  static delivery(
    state: ScratchState,
    ingest: FakeIngest,
    batchSize?: number,
    openQuestions = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    }),
  ): MailboxDelivery {
    return new MailboxDelivery({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
      openQuestions,
      uploader: ArtifactDelivery.uploader(state, ingest),
      batchSize,
    });
  }

  static async inboxNames(state: ScratchState): Promise<string[]> {
    return readdir(ArtifactDelivery.mailbox(state).inboxDirectory).catch(
      () => [],
    );
  }

  /** What the relay wrote as the verdict on the artifact's version. */
  static async status(state: ScratchState, version: number) {
    return JSON.parse(
      await readFile(
        ArtifactDelivery.mailbox(state).statusFile(
          ArtifactDelivery.ARTIFACT,
          version,
        ),
        'utf8',
      ),
    );
  }

  static sha256(content: string): string {
    return createHash('sha256').update(content).digest('hex');
  }

  static uploader(
    state: ScratchState,
    ingest: FakeIngest,
  ): MailboxArtifactUploader {
    const relayConfig = state.relayConfig(ingest.url);
    return new MailboxArtifactUploader({
      config: state.config,
      artifacts: new MissionControlArtifacts({ config: relayConfig }),
      confirmed: new FileConfirmedArtifacts({
        filePath: state.config.confirmedArtifactsPath,
      }),
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
    });
  }

  static mailbox(
    state: ScratchState,
    sessionId: string = ArtifactDelivery.SESSION,
  ): SessionMailbox {
    return new SessionMailbox({ root: state.config.mailboxRoot, sessionId });
  }

  /** Writes the content file the way `dash-hooks artifact` does and returns its hash. */
  static async content(
    state: ScratchState,
    content: string,
    sessionId: string = ArtifactDelivery.SESSION,
  ): Promise<string> {
    const sha256 = ArtifactDelivery.sha256(content);
    const file = ArtifactDelivery.mailbox(state, sessionId).artifactFile(
      sha256,
    );

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    ArtifactDelivery.SIZES.set(sha256, Buffer.byteLength(content));
    return sha256;
  }

  /** Ages a content file past the grace period, as one nobody has claimed for a long while. */
  static async age(
    state: ScratchState,
    sha256: string,
    sessionId: string = ArtifactDelivery.SESSION,
  ): Promise<void> {
    const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await utimes(
      ArtifactDelivery.mailbox(state, sessionId).artifactFile(sha256),
      old,
      old,
    );
  }

  /** An `agent.artifact` envelope naming one variant per hash, as the JSON text of an outbox file. */
  static envelope(props: {
    id: string;
    sha256s: string[];
    version?: number;
    sessionId?: string;
    artifactId?: string;
    bytes?: number;
  }): string {
    return JSON.stringify({
      schemaVersion: '1.0',
      kind: 'agent.artifact',
      id: props.id,
      emittedAt: '2026-12-05T10:00:00.000Z',
      payload: {
        sessionId: props.sessionId ?? ArtifactDelivery.SESSION,
        artifactId: props.artifactId ?? ArtifactDelivery.ARTIFACT,
        version: props.version ?? 1,
        title: 'Pick a layout',
        kind: 'html',
        widths: ['compact'],
        variants: props.sha256s.map((sha256, index) => ({
          key: `V${index}`,
          label: `Variant ${index}`,
          content: {
            sha256,
            bytes: props.bytes ?? ArtifactDelivery.SIZES.get(sha256) ?? 10,
            mediaType: 'text/html',
          },
        })),
      },
    });
  }

  /** Puts an artifact envelope in the session's outbox and returns its file. */
  static async publish(
    state: ScratchState,
    props: {
      id: string;
      sha256s: string[];
      version?: number;
      artifactId?: string;
      bytes?: number;
    },
  ): Promise<string> {
    return state.writeEnvelope(
      ArtifactDelivery.SESSION,
      props.id,
      ArtifactDelivery.envelope(props),
    );
  }
}
