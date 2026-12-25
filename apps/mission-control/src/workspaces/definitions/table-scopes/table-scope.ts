import { z } from 'zod';

/** How one table's rows are kept to the workspace that may see them. */
export const tableScopeSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('workspace') })
    .describe('Its rows name their workspace in `workspace_id`.'),
  z
    .object({
      kind: z.literal('inherits'),
      through: z.string().describe('The column that holds the parent row.'),
      parent: z.string().describe('The scoped table the column points at.'),
    })
    .describe(
      "Its rows belong to the workspace their parent row belongs to. `through` points at the parent table, or at the same key the parent's primary key points at. For such a shared key the database does not guarantee a parent row exists, so a row with no parent row belongs to no workspace.",
    ),
  z
    .object({ kind: z.literal('personal') })
    .describe('Its rows belong to one person.'),
  z
    .object({ kind: z.literal('system') })
    .describe('Its rows belong to the whole deployment.'),
  z
    .object({
      kind: z.literal('pending'),
      owner: z.string().min(1).describe('The work that will scope the table.'),
    })
    .describe('Workspace data that is not scoped yet.'),
]);

export type TableScope = z.infer<typeof tableScopeSchema>;
