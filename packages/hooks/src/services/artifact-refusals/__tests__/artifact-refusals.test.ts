import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxArtifactRefusals } from '#src/services/artifact-refusals/artifact-refusals.js';

const artifactId = '2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03';
const sessionId = 'session-a';
const issues = [{ path: 'payload.variants.0', message: 'No such width.' }];

let state: ScratchState;
let refusals: MailboxArtifactRefusals;
let mailbox: SessionMailbox;

beforeEach(() => {
  state = new ScratchState();
  refusals = new MailboxArtifactRefusals({
    mailboxRoot: state.config.mailboxRoot,
    log: new FileHookLog({ logPath: state.config.relayLogPath }),
  });
  mailbox = new SessionMailbox({ root: state.config.mailboxRoot, sessionId });
});

afterEach(async () => {
  await state.remove();
});

interface PublishedEnvelope {
  kind: string;
  id?: string;
  payload?: { artifactId: string; version: number; sessionId?: string };
}

interface RefusalRecord {
  artifactId: string;
  version: number;
  reason: string;
  issues: { path: string; message: string }[];
}

class RefusalFixture {
  static artifact(version: number): PublishedEnvelope {
    return {
      kind: 'agent.artifact',
      id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c01',
      payload: { artifactId, version, sessionId },
    };
  }

  static refuse(
    envelope: PublishedEnvelope,
    given: { reason: string; issues: { path: string; message: string }[] } = {
      reason: 'malformed',
      issues,
    },
  ): Promise<void> {
    return refusals.refuse({
      file: path.join(mailbox.outboxDirectory, 'artifact.json'),
      envelope,
      ...given,
    });
  }

  static async record(version: number): Promise<RefusalRecord> {
    return JSON.parse(
      await readFile(mailbox.refusedArtifactFile(artifactId, version), 'utf8'),
    );
  }
}

describe('MailboxArtifactRefusals', () => {
  it('writes the reason and issues beside the session’s artifact content', async () => {
    await RefusalFixture.refuse(RefusalFixture.artifact(2));

    expect(await RefusalFixture.record(2)).toEqual({
      artifactId,
      version: 2,
      reason: 'malformed',
      issues,
    });
    expect(await readdir(mailbox.artifactsDirectory)).toEqual([
      `.${artifactId}.v2.refused.json`,
    ]);
  });

  it('says the reason as the one issue when Mission Control named none', async () => {
    await RefusalFixture.refuse(RefusalFixture.artifact(1), {
      reason: 'unknown-kind',
      issues: [],
    });

    expect(await RefusalFixture.record(1)).toEqual({
      artifactId,
      version: 1,
      reason: 'unknown-kind',
      issues: [{ path: '', message: 'unknown-kind' }],
    });
  });

  it('replaces the record of an earlier refusal of the same version', async () => {
    await RefusalFixture.refuse(RefusalFixture.artifact(2));
    await RefusalFixture.refuse(RefusalFixture.artifact(2), {
      reason: 'too-large',
      issues: [],
    });

    expect(await RefusalFixture.record(2)).toEqual({
      artifactId,
      version: 2,
      reason: 'too-large',
      issues: [{ path: '', message: 'too-large' }],
    });
  });

  it.each([
    ['an agent.question', { kind: 'agent.question', id: artifactId }],
    [
      'an artifact whose id is not a UUID',
      {
        kind: 'agent.artifact',
        payload: { artifactId: 'nope', version: 1, sessionId },
      },
    ],
    [
      'an artifact version no status file can name',
      {
        kind: 'agent.artifact',
        payload: { artifactId, version: 0, sessionId },
      },
    ],
  ])('writes nothing for %s', async (_name, envelope) => {
    await RefusalFixture.refuse(envelope);

    expect(await TestRelay.exists(mailbox.sessionDirectory)).toBe(false);
  });
});

describe('MailboxArtifactRefusals deleting a record', () => {
  it('deletes the record of a version Mission Control has taken and leaves the other versions', async () => {
    await RefusalFixture.refuse(RefusalFixture.artifact(2));
    await RefusalFixture.refuse(RefusalFixture.artifact(3));

    await refusals.deleteRecord({
      file: path.join(mailbox.outboxDirectory, 'artifact.json'),
      envelope: RefusalFixture.artifact(2),
    });

    expect(await readdir(mailbox.artifactsDirectory)).toEqual([
      `.${artifactId}.v3.refused.json`,
    ]);
  });

  it('deletes nothing when there is no record', async () => {
    await refusals.deleteRecord({
      file: path.join(mailbox.outboxDirectory, 'artifact.json'),
      envelope: RefusalFixture.artifact(2),
    });

    expect(await TestRelay.exists(mailbox.artifactsDirectory)).toBe(false);
  });
});
