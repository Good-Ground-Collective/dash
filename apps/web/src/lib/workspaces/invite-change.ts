import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';
import type { WorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';

export const settingsInviteChangePropsSchema = z.object({
  invites: z.custom<Pick<WorkspaceInvites, 'create' | 'revoke'>>(),
});

/** What the Invites page does after a change. `stale` means the page no longer shows what Mission Control holds, so it loads again. */
export type InviteChangeOutcome =
  | { kind: 'created'; token: string }
  | { kind: 'revoked' }
  | { kind: 'stale'; message: string | null }
  | { kind: 'failed'; message: string };

/** Creating and revoking the active workspace's invites. */
export interface InviteChange {
  create(props: { role: WorkspaceRole }): Promise<InviteChangeOutcome>;
  revoke(props: { id: string }): Promise<InviteChangeOutcome>;
}

/** The refusals that mean the person can't manage invites here any more, or the invite is already gone. */
const staleCodes: ReadonlyMap<string, string | null> = new Map([
  ['WORKSPACE_PERMISSION_DENIED', null],
  ['NO_ACTIVE_WORKSPACE', null],
  ['INVITE_NOT_FOUND', null],
  ['INVITE_USED', 'That invite was already used'],
]);

export class SettingsInviteChange implements InviteChange {
  private readonly invites: Pick<WorkspaceInvites, 'create' | 'revoke'>;

  constructor(props: z.input<typeof settingsInviteChangePropsSchema>) {
    this.invites = settingsInviteChangePropsSchema.parse(props).invites;
  }

  async create(props: { role: WorkspaceRole }): Promise<InviteChangeOutcome> {
    try {
      const { token } = await this.invites.create(props);
      return { kind: 'created', token };
    } catch (cause) {
      return this.refused(cause, 'Couldn’t create the invite');
    }
  }

  async revoke(props: { id: string }): Promise<InviteChangeOutcome> {
    try {
      await this.invites.revoke(props);
      return { kind: 'revoked' };
    } catch (cause) {
      return this.refused(cause, 'Couldn’t revoke the invite');
    }
  }

  private refused(cause: unknown, message: string): InviteChangeOutcome {
    if (cause instanceof MissionControlError) {
      const stale = staleCodes.get(cause.code);
      if (stale !== undefined) return { kind: 'stale', message: stale };
      if (cause.status === 401) return { kind: 'stale', message: null };
    }
    return { kind: 'failed', message };
  }
}
