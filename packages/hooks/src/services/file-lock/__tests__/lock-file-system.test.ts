import { mkdirSync, mkdtempSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeLockFileSystem } from '#src/services/file-lock/lock-file-system.js';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-lock-fs-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('NodeLockFileSystem.remove', () => {
  it('leaves a lock directory and its live lease in place', async () => {
    const lockPath = path.join(directory, 'session.json.lock');
    mkdirSync(lockPath);
    await writeFile(path.join(lockPath, '1'), '');

    await expect(
      new NodeLockFileSystem().remove(lockPath),
    ).resolves.toBeUndefined();

    expect(await readdir(lockPath)).toEqual(['1']);
  });

  it('removes a regular file', async () => {
    const lockPath = path.join(directory, 'session.json.lock');
    await writeFile(lockPath, '');

    await new NodeLockFileSystem().remove(lockPath);

    expect(await readdir(directory)).toEqual([]);
  });
});
