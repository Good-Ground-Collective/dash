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
  rowSecurity: z.array(
    z.object({ table: z.string(), enabled: z.boolean(), forced: z.boolean() }),
  ),
  policies: z.array(
    z.object({
      table: z.string(),
      name: z.string(),
      command: z.string(),
      using: z
        .string()
        .nullable()
        .describe('Null for a policy that only checks new rows.'),
      withCheck: z
        .string()
        .nullable()
        .describe('Null when new rows are checked against `using`.'),
    }),
  ),
});

export type DatabaseSchema = z.infer<typeof databaseSchemaSchema>;
