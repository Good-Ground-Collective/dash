import { describe, expect, it } from 'vitest';

import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { MigrationJournal } from '#src/platform/__tests__/support/migration-journal.ts';

describe('MigrationJournal', () => {
  it('keeps the committed journal increasing in both migration number and when', async () => {
    const entries = await MigrationJournal.read(MigrationsFolder.path());

    expect(entries.length).toBeGreaterThan(0);
    expect(MigrationJournal.outOfOrder(entries)).toEqual([]);
  });

  it('names an entry whose when is lowered below its predecessor', () => {
    const entries = [
      { tag: '0001_a', when: 10 },
      { tag: '0002_b', when: 20 },
      { tag: '0003_c', when: 15 },
      { tag: '0004_d', when: 20 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0003_c', '0004_d']);
  });

  it('names a migration numbered after one that is dated later, whatever the journal order', () => {
    const entries = [
      { tag: '0001_a', when: 10 },
      { tag: '0003_c', when: 30 },
      { tag: '0002_b', when: 40 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0003_c']);
  });

  it('names an entry journaled after a later-dated one even when its number is in order', () => {
    const entries = [
      { tag: '0001_a', when: 10 },
      { tag: '0003_c', when: 30 },
      { tag: '0002_b', when: 20 },
    ];

    expect(MigrationJournal.outOfOrder(entries)).toEqual(['0002_b']);
  });
});
