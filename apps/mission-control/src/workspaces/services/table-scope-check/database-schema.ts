import { z } from 'zod';

/** What a database says about its own tables, as far as scoping them depends on it. */
export const databaseSchemaSchema = z.object({
  tables: z.array(z.string()),
  columns: z.array(
    z.object({ table: z.string(), column: z.string(), notNull: z.boolean() }),
  ),
  primaryKeys: z.array(
    z.object({ table: z.string(), columns: z.array(z.string()) }),
  ),
  foreignKeys: z.array(
    z.object({
      table: z.string(),
      columns: z.array(z.string()),
      parent: z.string(),
      referencedColumns: z
        .array(z.string())
        .describe('The columns of `parent` pointed at, in `columns` order.'),
    }),
  ),
});

export type DatabaseSchema = z.infer<typeof databaseSchemaSchema>;
