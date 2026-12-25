import type {
  MemoryMemberRow,
  MemoryWorkspaceRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import type { InviteState } from '#src/workspaces/contracts/workspace-invite.ts';
import { InviteStanding } from '#src/workspaces/definitions/invite-standing/invite-standing.ts';
import type {
  NewWorkspaceInvite,
  OpenWorkspaceInvite,
  WorkspaceInviteRepository,
} from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';

/** A `workspaceInvite` row as Better Auth's memory adapter holds it. */
export type MemoryInviteRow = InviteState &
  NewWorkspaceInvite & { usedBy: string | null; createdAt: Date };

/** Invites held in memory, over the same rows as Better Auth's memory tables when given them. */
export class InMemoryWorkspaceInvites implements WorkspaceInviteRepository {
  private readonly invites: MemoryInviteRow[];
  private readonly workspaces: MemoryWorkspaceRow[];
  private readonly members: MemoryMemberRow[];

  constructor(props: {
    invites?: MemoryInviteRow[];
    workspaces: MemoryWorkspaceRow[];
    members: MemoryMemberRow[];
  }) {
    this.invites = props.invites ?? [];
    this.workspaces = props.workspaces;
    this.members = props.members;
  }

  async create(invite: NewWorkspaceInvite): Promise<OpenWorkspaceInvite> {
    const row = {
      ...invite,
      id: crypto.randomUUID(),
      usedAt: null,
      usedBy: null,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.invites.push(row);
    return this.toOpen(row);
  }

  async findByTokenHash(props: {
    tokenHash: string;
  }): Promise<(InviteState & { workspaceName: string }) | null> {
    const row = this.invites.find(
      (invite) => invite.tokenHash === props.tokenHash,
    );
    const workspace = this.workspaces.find(({ id }) => id === row?.workspaceId);
    return row === undefined || workspace === undefined
      ? null
      : { ...this.toState(row), workspaceName: workspace.name };
  }

  async findInWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<InviteState | null> {
    const row = this.find(props);
    return row === undefined ? null : this.toState(row);
  }

  async listOpen(props: {
    workspaceId: string;
  }): Promise<OpenWorkspaceInvite[]> {
    return this.invites
      .filter(
        (invite) =>
          invite.workspaceId === props.workspaceId &&
          InviteStanding.refusalOf(invite) === null,
      )
      .map((invite) => this.toOpen(invite));
  }

  async revoke(props: { id: string; workspaceId: string }): Promise<boolean> {
    const row = this.find(props);
    if (row === undefined || row.usedAt !== null || row.revokedAt !== null) {
      return false;
    }
    row.revokedAt = new Date();
    return true;
  }

  async redeem(props: {
    tokenHash: string;
    userId: string;
  }): Promise<{ workspaceId: string } | null> {
    const row = this.invites.find(
      (invite) => invite.tokenHash === props.tokenHash,
    );
    if (row === undefined || InviteStanding.refusalOf(row) !== null) {
      return null;
    }

    row.usedAt = new Date();
    row.usedBy = props.userId;
    const joined = this.members.some(
      (member) =>
        member.workspaceId === row.workspaceId &&
        member.userId === props.userId,
    );
    if (!joined) {
      this.members.push({
        workspaceId: row.workspaceId,
        userId: props.userId,
        role: row.role,
        lastUsedAt: null,
        createdAt: new Date(),
      });
    }
    return { workspaceId: row.workspaceId };
  }

  private find(props: {
    id: string;
    workspaceId: string;
  }): MemoryInviteRow | undefined {
    return this.invites.find(
      (invite) =>
        invite.id === props.id && invite.workspaceId === props.workspaceId,
    );
  }

  private toOpen(row: MemoryInviteRow): OpenWorkspaceInvite {
    return { id: row.id, role: row.role, expiresAt: row.expiresAt };
  }

  private toState(row: MemoryInviteRow): InviteState {
    return {
      ...this.toOpen(row),
      workspaceId: row.workspaceId,
      usedAt: row.usedAt,
      revokedAt: row.revokedAt,
    };
  }
}
