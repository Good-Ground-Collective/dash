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

  /** The tags of entries whose `when` does not exceed that of every lower-numbered entry: numbers and dates must increase together, or the migrator skips the migration once a later one has run. */
  static outOfOrder(entries: MigrationJournalEntry[]): string[] {
    const numbered = entries
      .map((entry) => ({ entry, number: Number.parseInt(entry.tag, 10) }))
      .toSorted((a, b) => a.number - b.number);
    let latest = Number.NEGATIVE_INFINITY;
    const outOfOrder: string[] = [];
    for (const { entry } of numbered) {
      if (entry.when <= latest) outOfOrder.push(entry.tag);
      latest = Math.max(latest, entry.when);
    }
    return outOfOrder;
  }
}
