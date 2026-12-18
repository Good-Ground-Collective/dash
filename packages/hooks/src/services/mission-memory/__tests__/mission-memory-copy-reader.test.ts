import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { RecallFixtures } from '#src/__tests__/support/recall-fixtures/recall-fixtures.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { FileMissionMemoryCopyReader } from '#src/services/mission-memory/mission-memory-copy-reader.js';

const scope = { repository: 'acme/tracker', kind: 'epic', id: '979' } as const;
const copy = {
  fetchedAt: '2026-12-05T10:00:00Z',
  scope,
  etag: '"abc"',
  memory: { scope, notes: [RecallFixtures.OBSERVATION] },
};
const emptyCopy = { ...copy, memory: { scope, notes: [] } };

let state: ScratchState;
let reader: FileMissionMemoryCopyReader;

beforeEach(() => {
  state = new ScratchState();
  reader = new FileMissionMemoryCopyReader({
    config: state.config,
    log: new FileHookLog({ logPath: state.config.logPath }),
  });
});

afterEach(async () => {
  await state.remove();
});

class CopyFiles {
  /** Writes `<name>.json` into the scratch bench folder, as the bench daemon does. */
  static async install(name: string, text: string): Promise<void> {
    await mkdir(state.config.missionMemoryDirectory, { recursive: true });
    await writeFile(
      path.join(state.config.missionMemoryDirectory, `${name}.json`),
      text,
    );
  }
}

describe('FileMissionMemoryCopyReader', () => {
  it('reads a copy', async () => {
    await CopyFiles.install('epic-1', JSON.stringify(copy));

    expect(await reader.read('epic-1')).toEqual({ status: 'found', copy });
  });

  it('a missing folder means no bench', async () => {
    expect(await reader.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'no-bench',
    });
  });

  it('a missing file means not fetched yet', async () => {
    await mkdir(state.config.missionMemoryDirectory, { recursive: true });

    expect(await reader.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'not-fetched-yet',
    });
  });

  it('an unparsable file means not fetched yet and is logged', async () => {
    await CopyFiles.install('epic-1', '{ not json');

    expect(await reader.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'not-fetched-yet',
    });
    expect(await readFile(state.config.logPath, 'utf8')).toContain(
      'mission-memory',
    );
  });

  it('an empty set is found, not missing', async () => {
    await CopyFiles.install('epic-1', JSON.stringify(emptyCopy));

    expect(await reader.read('epic-1')).toEqual({
      status: 'found',
      copy: emptyCopy,
    });
  });
});

describe('FileMissionMemoryCopyReader checking the folder', () => {
  it('a file missing fetchedAt means not fetched yet and is logged', async () => {
    const { fetchedAt: _fetchedAt, ...incomplete } = copy;

    await CopyFiles.install('epic-1', JSON.stringify(incomplete));

    expect(await reader.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'not-fetched-yet',
    });
    expect(await readFile(state.config.logPath, 'utf8')).toContain(
      'mission-memory',
    );
  });

  it('a file where the folder should be means no bench, without a log line', async () => {
    await writeFile(state.config.missionMemoryDirectory, 'not a folder');

    expect(await reader.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'no-bench',
    });
    await expect(readFile(state.config.logPath, 'utf8')).rejects.toThrow();
  });

  it('a folder that cannot be examined means not fetched yet and is logged', async () => {
    const blocker = path.join(state.directory, 'blocker');

    await writeFile(blocker, 'not a folder');

    const blocked = new FileMissionMemoryCopyReader({
      config: new HooksConfig({
        stateDirectory: path.join(blocker, 'state'),
        mailboxRoot: path.join(state.directory, 'mailbox'),
      }),
      log: new FileHookLog({ logPath: state.config.logPath }),
    });

    expect(await blocked.read('epic-1')).toEqual({
      status: 'unavailable',
      reason: 'not-fetched-yet',
    });
    expect(await readFile(state.config.logPath, 'utf8')).toContain(
      'mission-memory',
    );
  });
});
