import { z } from 'zod';

const seededRowsPropsSchema = z.object({
  tag: z.enum(['a', 'b']).describe('Tells one seeded workspace from another.'),
  ownerId: z.uuid(),
  memberId: z.uuid(),
});

/** The ids, people and inserts of one seeded workspace. */
export class SeededRows {
  readonly tag: string;
  readonly ownerId: string;
  readonly memberId: string;
  readonly workspaceId: string;

  constructor(props: z.input<typeof seededRowsPropsSchema>) {
    const parsed = seededRowsPropsSchema.parse(props);
    this.tag = parsed.tag;
    this.ownerId = parsed.ownerId;
    this.memberId = parsed.memberId;
    this.workspaceId = this.id(1);
  }

  /** An id of this workspace's, told apart by `number`. */
  id(number: number): string {
    return `${this.tag.repeat(8)}-0000-4000-8000-${String(number).padStart(12, '0')}`;
  }

  /** The statement that writes one row, each key naming its column in camelCase. Postgres reads each quoted value as its column's type. */
  insert(
    table: string,
    row: Record<string, string | number | boolean>,
  ): string {
    const columns = Object.keys(row).map(
      (key) => `"${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}"`,
    );
    const values = Object.values(row).map(
      (value) => `'${String(value).replaceAll("'", "''")}'`,
    );
    return `insert into "${table}" (${columns.join(', ')}) values (${values.join(', ')})`;
  }
}
