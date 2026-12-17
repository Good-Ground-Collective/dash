import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ArtifactStatus } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

type StatusPayload = ArtifactStatus['payload'];

/** What the forwarder writes when Dash refuses a version. */
export interface RefusalRecord {
  artifactId: string;
  version: number;
  reason: string;
  issues: { path: string; message: string }[];
}

/** The files Dash and the forwarder leave for one artifact version, written into a mailbox the way they write them. */
export class VerdictFiles {
  static readonly ARTIFACT = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01';
  static readonly OTHER_ARTIFACT = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b02';
  static readonly SESSION = 'session-a';
  static readonly URL = 'https://dash.example.com/artifacts/0198f3c2';

  /** An `artifact.status` envelope for this artifact version, with any of its payload overridden. */
  static status(overrides: Partial<StatusPayload> = {}): ArtifactStatus {
    return {
      schemaVersion: '1.1',
      kind: 'artifact.status',
      id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c77',
      emittedAt: '2026-12-05T10:00:00.000Z',
      payload: {
        sessionId: VerdictFiles.SESSION,
        artifactId: VerdictFiles.ARTIFACT,
        artifactVersion: 1,
        state: 'accepted',
        url: VerdictFiles.URL,
        problems: [],
        ...overrides,
      },
    };
  }

  /** A refusal record as the forwarder writes it, with any of it overridden. */
  static refusal(overrides: Partial<RefusalRecord> = {}): RefusalRecord {
    return {
      artifactId: VerdictFiles.ARTIFACT,
      version: 1,
      reason: 'invalid',
      issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
      ...overrides,
    };
  }

  /** Writes the status file of `artifactId` at `version`, and returns its path. */
  static async writeStatus(props: {
    mailbox: SessionMailbox;
    artifactId?: string;
    version?: number;
    content: ArtifactStatus;
  }): Promise<string> {
    return VerdictFiles.writeStatusText({
      ...props,
      text: JSON.stringify(props.content),
    });
  }

  /** Writes `text` as the status file, whatever it holds. */
  static async writeStatusText(props: {
    mailbox: SessionMailbox;
    artifactId?: string;
    version?: number;
    text: string;
  }): Promise<string> {
    return VerdictFiles.write(
      props.mailbox.statusFile(
        props.artifactId ?? VerdictFiles.ARTIFACT,
        props.version ?? 1,
      ),
      props.text,
    );
  }

  /** Writes the refusal record of `artifactId` at `version`, and returns its path. */
  static async writeRefusal(props: {
    mailbox: SessionMailbox;
    artifactId?: string;
    version?: number;
    content: RefusalRecord;
  }): Promise<string> {
    return VerdictFiles.writeRefusalText({
      ...props,
      text: JSON.stringify(props.content),
    });
  }

  /** Writes `text` as the refusal record, whatever it holds. */
  static async writeRefusalText(props: {
    mailbox: SessionMailbox;
    artifactId?: string;
    version?: number;
    text: string;
  }): Promise<string> {
    return VerdictFiles.write(
      props.mailbox.refusedArtifactFile(
        props.artifactId ?? VerdictFiles.ARTIFACT,
        props.version ?? 1,
      ),
      props.text,
    );
  }

  private static async write(file: string, text: string): Promise<string> {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
    return file;
  }
}
