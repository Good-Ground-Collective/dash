import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionMemoryCopy } from '#src/services/mission-memory/mission-memory-copy.js';

const scope = { repository: 'acme/tracker', kind: 'epic', id: '979' } as const;
const copy = {
  fetchedAt: '2026-12-05T10:00:00Z',
  scope,
  etag: '"abc"',
  memory: { scope, notes: [] },
};

let state: ScratchState;
let reader: FileMissionMemoryCopy;

beforeEach(() => {
  state = new ScratchState();
  reader = new FileMissionMemoryCopy({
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

describe('FileMissionMemoryCopy', () => {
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
    await CopyFiles.install('epic-1', JSON.stringify(copy));

    expect(await reader.read('epic-1')).toMatchObject({
      status: 'found',
      copy: { memory: { notes: [] } },
    });
  });
});
