import { z } from 'zod';

/** What a person is in a workspace. */
export const workspaceRoleSchema = z.enum(['owner', 'member']);

export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;
