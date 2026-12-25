import { z } from 'zod';

import { workspaceNameSchema } from '#src/workspaces/contracts/workspace.ts';
import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

/** What decides whether an invite can still be redeemed, as storage holds it. */
export const inviteStateSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  role: workspaceRoleSchema,
  expiresAt: z.date(),
  usedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
});

export type InviteState = z.infer<typeof inviteStateSchema>;

export const newInviteSchema = z.object({
  role: workspaceRoleSchema.describe('The role whoever redeems the link gets.'),
});

/** An invite that can still be redeemed, without its token. */
export const openInviteSchema = z.object({
  id: z.uuid(),
  role: workspaceRoleSchema,
  expiresAt: z.iso.datetime(),
});

export type OpenInvite = z.infer<typeof openInviteSchema>;

export const openInvitesSchema = z.object({
  invites: z.array(openInviteSchema),
});

export const createdInviteSchema = openInviteSchema.extend({
  token: z
    .string()
    .describe(
      'The secret part of the invite link. Only its hash is stored, so this is the one time it is shown.',
    ),
});

export type CreatedInvite = z.infer<typeof createdInviteSchema>;

export const inviteTokenSchema = z.object({
  token: z.string().trim().min(1).max(200).describe('From the invite link.'),
});

export type InviteToken = z.infer<typeof inviteTokenSchema>;

export const invitePreviewSchema = z.object({
  workspaceName: workspaceNameSchema,
  role: workspaceRoleSchema,
});

export type InvitePreview = z.infer<typeof invitePreviewSchema>;

export const joinedWorkspaceSchema = z.object({
  workspaceId: z.uuid().describe('The workspace joined.'),
  switched: z
    .boolean()
    .describe(
      'Whether the session now has that workspace active. The person is a member either way.',
    ),
});

export type JoinedWorkspace = z.infer<typeof joinedWorkspaceSchema>;

export const inviteBeginSchema = inviteTokenSchema.extend({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

export type InviteBegin = z.input<typeof inviteBeginSchema>;

export const inviteEnrolmentSchema = z.object({
  enrolment: z
    .string()
    .describe(
      'Single-use and short-lived. Pass it as the passkey registration `context`, with `createSession`.',
    ),
});

/** What a started invite sign-up remembers between its begin call and passkey verification. It doesn't hold the token. */
export const inviteGrantSchema = z.object({
  inviteId: z.uuid(),
  name: z.string().min(1),
  email: z.email(),
});

export type InviteGrant = z.infer<typeof inviteGrantSchema>;
