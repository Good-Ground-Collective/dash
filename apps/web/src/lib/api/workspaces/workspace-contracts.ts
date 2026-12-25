import { z } from 'zod';

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  permissions: z
    .array(z.string())
    .default([])
    .describe(
      'What the person may do in the workspace. Empty when Mission Control doesn’t report it.',
    ),
});

/** The person's workspaces and the one their session is acting in, which is `null` when it is none of them. */
export const myWorkspacesSchema = z.object({
  workspaces: z.array(workspaceSchema),
  activeWorkspaceId: z.string().nullable(),
});

export type Workspace = z.infer<typeof workspaceSchema>;
export type MyWorkspaces = z.infer<typeof myWorkspacesSchema>;
