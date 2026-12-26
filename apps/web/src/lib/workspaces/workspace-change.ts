import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { WorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';

export const settingsWorkspaceChangePropsSchema = z.object({
  workspaces: z.custom<Omit<WorkspaceAdministration, 'create' | 'members'>>(),
});

/**
 * What a change to the active workspace came to. `stale` means the page no longer shows what
 * Mission Control holds, such as after the person's role changed, so it loads again. `not-fresh`
 * means the person must confirm with a passkey first.
 */
export type WorkspaceChangeOutcome =
  | { kind: 'done' }
  | { kind: 'not-fresh' }
  | { kind: 'stale'; message: string | null }
  | { kind: 'failed'; message: string };

/** Renaming and deleting a workspace, and changing who is in it. */
export interface WorkspaceChange {
  rename(props: {
    workspaceId: string;
    name: string;
  }): Promise<WorkspaceChangeOutcome>;
  delete(props: { workspaceId: string }): Promise<WorkspaceChangeOutcome>;
  changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceChangeOutcome>;
  removeMember(props: {
    workspaceId: string;
    userId: string;
  }): Promise<WorkspaceChangeOutcome>;
  leave(props: { workspaceId: string }): Promise<WorkspaceChangeOutcome>;
}

const staleMessages: ReadonlyMap<string, string> = new Map([
  ['WORKSPACE_PERMISSION_DENIED', 'You can’t do that'],
  ['WORKSPACE_MEMBER_NOT_FOUND', 'That person is no longer a member'],
  ['WORKSPACE_NOT_FOUND', 'That workspace is gone'],
]);

export class SettingsWorkspaceChange implements WorkspaceChange {
  private readonly workspaces: Omit<
    WorkspaceAdministration,
    'create' | 'members'
  >;

  constructor(props: z.input<typeof settingsWorkspaceChangePropsSchema>) {
    this.workspaces =
      settingsWorkspaceChangePropsSchema.parse(props).workspaces;
  }

  rename(props: {
    workspaceId: string;
    name: string;
  }): Promise<WorkspaceChangeOutcome> {
    return this.outcomeOf({
      change: () => this.workspaces.rename(props),
      failed: 'Couldn’t rename the workspace',
    });
  }

  delete(props: { workspaceId: string }): Promise<WorkspaceChangeOutcome> {
    return this.outcomeOf({
      change: () => this.workspaces.delete(props),
      failed: 'Couldn’t delete the workspace',
    });
  }

  changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceChangeOutcome> {
    return this.outcomeOf({
      change: () => this.workspaces.changeRole(props),
      failed: 'Couldn’t change the role',
      lastOwner: 'The last owner can’t be demoted',
    });
  }

  removeMember(props: {
    workspaceId: string;
    userId: string;
  }): Promise<WorkspaceChangeOutcome> {
    return this.outcomeOf({
      change: () => this.workspaces.removeMember(props),
      failed: 'Couldn’t remove them',
      lastOwner: 'The last owner can’t be removed',
    });
  }

  leave(props: { workspaceId: string }): Promise<WorkspaceChangeOutcome> {
    return this.outcomeOf({
      change: () => this.workspaces.leave(props),
      failed: 'Couldn’t leave the workspace',
      lastOwner: 'The last owner can’t leave',
    });
  }

  private async outcomeOf(props: {
    change: () => Promise<void>;
    failed: string;
    lastOwner?: string;
  }): Promise<WorkspaceChangeOutcome> {
    try {
      await props.change();
      return { kind: 'done' };
    } catch (cause) {
      if (!(cause instanceof MissionControlError)) {
        return { kind: 'failed', message: props.failed };
      }
      return this.refused({ ...props, cause });
    }
  }

  private refused(props: {
    cause: MissionControlError;
    failed: string;
    lastOwner?: string;
  }): WorkspaceChangeOutcome {
    const { code, status } = props.cause;
    if (code === 'SESSION_NOT_FRESH') return { kind: 'not-fresh' };
    if (code === 'WORKSPACE_LAST_OWNER') {
      return { kind: 'failed', message: props.lastOwner ?? props.failed };
    }

    const stale = staleMessages.get(code);
    if (stale !== undefined) return { kind: 'stale', message: stale };
    if (status === 401) return { kind: 'stale', message: null };

    return { kind: 'failed', message: props.failed };
  }
}
