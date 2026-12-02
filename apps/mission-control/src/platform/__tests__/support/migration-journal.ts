import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

const journalSchema = z.object({
  entries: z.array(
    z.object({ idx: z.number().int(), tag: z.string(), when: z.number() }),
  ),
});

/** One migration as drizzle's journal records it. */
export type MigrationJournalEntry = z.infer<
  typeof journalSchema
>['entries'][number];

/**
 * The drizzle journal of a migrations folder, whose `when` order decides which
 * migrations the migrator applies.
 */
export class MigrationJournal {
  /** The entries of `meta/_journal.json` in the migrations folder, in journal order. */
  static async read(folder: string): Promise<MigrationJournalEntry[]> {
    const text = await readFile(join(folder, 'meta', '_journal.json'), 'utf8');
    return journalSchema.parse(JSON.parse(text)).entries;
  }

  /**
   * The tags, once each in journal order, of entries whose `when` does not exceed
   * the previous journal entry's (the migrator walks the journal in array order and
   * skips any entry not later than the last applied one) or the greatest `when`
   * among lower-numbered entries (numbers and dates must increase together).
   * Migration numbers are the journal's own `idx`.
   */
  static outOfOrder(entries: MigrationJournalEntry[]): string[] {
    return entries
      .filter((entry, index) => {
        const previous = entries[index - 1];
        if (previous !== undefined && entry.when <= previous.when) return true;
        return entries.some(
          (other) => other.idx < entry.idx && entry.when <= other.when,
        );
      })
      .map((entry) => entry.tag);
  }
}
