import { z } from 'zod';
import type { WorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
import type { Workspaces } from '#lib/api/workspaces/workspaces.ts';
import type { PasskeyAuth } from '#lib/auth/passkey-auth.ts';

/** Reads the signed-in person's email, `null` when nobody is. Rejects when that can't be told. */
export type ViewerReader = () => Promise<string | null>;

export const linkInviteFlowPropsSchema = z.object({
  auth: z.custom<
    Pick<
      PasskeyAuth,
      'acceptInvite' | 'prepareEnrolment' | 'enrol' | 'signIn' | 'signOut'
    >
  >(),
  invites: z.custom<Pick<WorkspaceInvites, 'preview' | 'join'>>(),
  workspaces: z.custom<Pick<Workspaces, 'switchTo'>>(),
});

export type LinkInviteFlowProps = z.input<typeof linkInviteFlowPropsSchema>;
