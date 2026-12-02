import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string(), when: z.number() })),
});

/** One migration as drizzle's journal records it. */
export type MigrationJournalEntry = z.infer<
  typeof journalSchema
>['entries'][number];

/** The drizzle journal of a migrations folder, whose `when` order decides which migrations the migrator applies. */
export class MigrationJournal {
  /** The entries of `meta/_journal.json` in the given migrations folder, in journal order. */
  static async read(folder: string): Promise<MigrationJournalEntry[]> {
    const text = await readFile(join(folder, 'meta', '_journal.json'), 'utf8');
    return journalSchema.parse(JSON.parse(text)).entries;
  }

  /** The tags of entries whose `when` does not exceed the entry before them: the migrator skips those once a later one has run. */
  static outOfOrder(entries: MigrationJournalEntry[]): string[] {
    return entries
      .filter((entry, index) => {
        const previous = entries[index - 1];
        return previous !== undefined && entry.when <= previous.when;
      })
      .map((entry) => entry.tag);
  }
}
