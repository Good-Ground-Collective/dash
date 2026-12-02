import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { MigrationJournal } from '#src/platform/__tests__/support/migration-journal.ts';

describe('MigrationJournal', () => {
  it('keeps the committed journal increasing in both migration number and when', async () => {
    const entries = await MigrationJournal.read(MigrationsFolder.path());

    expect(entries.length).toBeGreaterThan(0);
    expect(MigrationJournal.outOfOrder(entries)).toEqual([]);
  });

  it('names a lowered entry and each later entry not dated after every lower-numbered one', () => {
    const entries = [
      { idx: 1, tag: '0001_a', when: 10 },
      { idx: 2, tag: '0002_b', when: 20 },
      { idx: 3, tag: '0003_c', when: 15 },
      { idx: 4, tag: '0004_d', when: 20 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0003_c', '0004_d']);
  });

  it('names a migration numbered after one that is dated later, whatever the journal order', () => {
    const entries = [
      { idx: 1, tag: '0001_a', when: 10 },
      { idx: 3, tag: '0003_c', when: 30 },
      { idx: 2, tag: '0002_b', when: 40 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0003_c']);
  });

  it('names an entry journaled after a later-dated one even when its number is in order', () => {
    const entries = [
      { idx: 1, tag: '0001_a', when: 10 },
      { idx: 3, tag: '0003_c', when: 30 },
      { idx: 2, tag: '0002_b', when: 20 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0002_b']);
  });

  it('rejects a journal entry that lacks an idx', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'migration-journal-'));
    try {
      await mkdir(join(folder, 'meta'));
      await writeFile(
        join(folder, 'meta', '_journal.json'),
        JSON.stringify({ entries: [{ tag: '0001_a', when: 10 }] }),
      );

      await expect(MigrationJournal.read(folder)).rejects.toMatchObject({
        name: 'ZodError',
        issues: [{ path: ['entries', 0, 'idx'] }],
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
