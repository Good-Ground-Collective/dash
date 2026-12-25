import { z } from 'zod';

export const workspaceRoleSchema = z.enum(['owner', 'member']);

/** An invite that can still be redeemed. Its link is only ever answered by creating it. */
export const openInviteSchema = z.object({
  id: z.string(),
  role: workspaceRoleSchema,
  expiresAt: z.iso.datetime(),
});

export const openInvitesSchema = z.object({
  invites: z.array(openInviteSchema),
});

export const createdInviteSchema = openInviteSchema.extend({
  token: z
    .string()
    .describe('The secret part of the invite link, answered this once.'),
});

/** What an invite link offers whoever opens it. */
export const invitePreviewSchema = z.object({
  workspaceName: z.string(),
  role: workspaceRoleSchema,
});

export const joinedWorkspaceSchema = z.object({
  workspaceId: z.string(),
  switched: z
    .boolean()
    .describe(
      'Whether the session now acts in that workspace. The person is a member either way.',
    ),
});

export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;
export type OpenInvite = z.infer<typeof openInviteSchema>;
export type CreatedInvite = z.infer<typeof createdInviteSchema>;
export type InvitePreview = z.infer<typeof invitePreviewSchema>;
export type JoinedWorkspace = z.infer<typeof joinedWorkspaceSchema>;
