import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { VerdictReader } from '#src/services/verdict-waiter/verdict-reader.js';

let root: string;
let mailbox: SessionMailbox;

class Looking {
  static at(version = 1) {
    return VerdictReader.look({
      mailbox,
      sessionId: VerdictFiles.SESSION,
      artifactId: VerdictFiles.ARTIFACT,
      version,
    });
  }
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dash-verdict-'));
  mailbox = new SessionMailbox({ root, sessionId: VerdictFiles.SESSION });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('VerdictReader finding a verdict for the version', () => {
  it('finds nothing when no file exists', async () => {
    expect(await Looking.at()).toEqual({
      decided: undefined,
      unusableFiles: [],
    });
  });

  it('reads an accepted verdict with its link', async () => {
    const file = await VerdictFiles.writeStatus({
      mailbox,
      content: VerdictFiles.status(),
    });

    expect(await Looking.at()).toEqual({
      decided: {
        status: 'accepted',
        file,
        verdict: VerdictFiles.status().payload,
      },
      unusableFiles: [],
    });
  });

  it('reads an accepted verdict that has no link', async () => {
    const content = VerdictFiles.status({ url: undefined });
    const file = await VerdictFiles.writeStatus({ mailbox, content });

    expect(await Looking.at()).toEqual({
      decided: { status: 'accepted', file, verdict: content.payload },
      unusableFiles: [],
    });
  });

  it('reads a rejected verdict with its problems', async () => {
    const content = VerdictFiles.status({
      state: 'rejected',
      url: undefined,
      problems: [
        { code: 'missing-viewport', message: 'There is no viewport tag.' },
      ],
    });
    const file = await VerdictFiles.writeStatus({ mailbox, content });

    expect(await Looking.at()).toEqual({
      decided: { status: 'rejected', file, verdict: content.payload },
      unusableFiles: [],
    });
  });
});

describe('VerdictReader refusing to take another version for this one', () => {
  it.each([
    ['another version', { artifactVersion: 2 }],
    ['another artifact', { artifactId: VerdictFiles.OTHER_ARTIFACT }],
    ['another session', { sessionId: 'session-b' }],
  ])(
    'ignores a status file whose payload is for %s',
    async (_name, overrides) => {
      const file = await VerdictFiles.writeStatus({
        mailbox,
        content: VerdictFiles.status(overrides),
      });

      expect(await Looking.at()).toEqual({
        decided: undefined,
        unusableFiles: [file],
      });
    },
  );

  it('ignores an accepted verdict that lists problems', async () => {
    const file = await VerdictFiles.writeStatus({
      mailbox,
      content: VerdictFiles.status({
        problems: [{ code: 'overflow', message: 'Too wide.' }],
      }),
    });

    expect(await Looking.at()).toEqual({
      decided: undefined,
      unusableFiles: [file],
    });
  });

  it('does not find the verdict of an earlier version of the artifact', async () => {
    await VerdictFiles.writeStatus({
      mailbox,
      version: 1,
      content: VerdictFiles.status(),
    });

    expect(await Looking.at(2)).toEqual({
      decided: undefined,
      unusableFiles: [],
    });
  });

  it.each([
    ['text that is not JSON', 'not json at all'],
    ['half a file', '{"schemaVersion":"1.1","kind":"artifact.sta'],
    ['an empty file', ''],
    ['JSON of another message kind', '{"kind":"agent.answer"}'],
  ])('ignores a status file holding %s', async (_name, text) => {
    const file = await VerdictFiles.writeStatusText({ mailbox, text });

    expect(await Looking.at()).toEqual({
      decided: undefined,
      unusableFiles: [file],
    });
  });
});

describe('VerdictReader reading a refusal record', () => {
  it('reads the reason and issues of the refusal of this version', async () => {
    const file = await VerdictFiles.writeRefusal({
      mailbox,
      content: VerdictFiles.refusal(),
    });

    expect(await Looking.at()).toEqual({
      decided: {
        status: 'refused',
        file,
        reason: 'invalid',
        issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
      },
      unusableFiles: [],
    });
  });

  it.each([
    ['another version', JSON.stringify(VerdictFiles.refusal({ version: 2 }))],
    [
      'another artifact',
      JSON.stringify(
        VerdictFiles.refusal({ artifactId: VerdictFiles.OTHER_ARTIFACT }),
      ),
    ],
    [
      'a record with no issues list',
      JSON.stringify({
        artifactId: VerdictFiles.ARTIFACT,
        version: 1,
        reason: 'invalid',
      }),
    ],
    ['text that is not JSON', 'oops'],
  ])('ignores a refusal record for %s', async (_name, text) => {
    const file = await VerdictFiles.writeRefusalText({ mailbox, text });

    expect(await Looking.at()).toEqual({
      decided: undefined,
      unusableFiles: [file],
    });
  });
});

describe('VerdictReader choosing between the inbox and the refusal record', () => {
  it('prefers the verdict in the inbox when a refusal record exists too', async () => {
    const status = await VerdictFiles.writeStatus({
      mailbox,
      content: VerdictFiles.status(),
    });
    await VerdictFiles.writeRefusal({
      mailbox,
      content: VerdictFiles.refusal(),
    });

    expect(await Looking.at()).toEqual({
      decided: {
        status: 'accepted',
        file: status,
        verdict: VerdictFiles.status().payload,
      },
      unusableFiles: [],
    });
  });

  it('reads the refusal record when the status file is unusable', async () => {
    await VerdictFiles.writeStatusText({ mailbox, text: 'oops' });
    const refusal = await VerdictFiles.writeRefusal({
      mailbox,
      content: VerdictFiles.refusal(),
    });

    expect(await Looking.at()).toEqual({
      decided: {
        status: 'refused',
        file: refusal,
        reason: 'invalid',
        issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
      },
      unusableFiles: [],
    });
  });
});
