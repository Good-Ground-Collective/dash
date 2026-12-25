import type {
  PersonWorkspace,
  WorkspaceMembership,
} from '#src/workspaces/contracts/workspace.ts';
import {
  type WorkspaceRole,
  workspaceRoleSchema,
} from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import { WorkspaceMemberExistsError } from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** The workspaces and memberships held in memory, listed in the order they were created. */
export class InMemoryWorkspaces implements WorkspaceRepository {
  private readonly workspaces: { id: string; name: string }[] = [];
  private readonly members: WorkspaceMembership[] = [];

  async listForPerson(props: { userId: string }): Promise<PersonWorkspace[]> {
    return this.workspaces.flatMap((workspace) => {
      const found = this.find({
        userId: props.userId,
        workspaceId: workspace.id,
      });
      return found === undefined
        ? []
        : [{ ...workspace, role: found.role, lastUsedAt: found.lastUsedAt }];
    });
  }

  async membership(props: {
    userId: string;
    workspaceId: string;
  }): Promise<WorkspaceMembership | null> {
    return this.find(props) ?? null;
  }

  async create(props: {
    name: string;
    ownerUserId: string;
  }): Promise<PersonWorkspace> {
    const workspace = { id: crypto.randomUUID(), name: props.name };
    this.workspaces.push(workspace);
    this.members.push({
      workspaceId: workspace.id,
      userId: props.ownerUserId,
      role: workspaceRoleSchema.enum.owner,
      lastUsedAt: null,
    });
    return {
      ...workspace,
      role: workspaceRoleSchema.enum.owner,
      lastUsedAt: null,
    };
  }

  async addMember(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembership> {
    if (this.find(props) !== undefined) {
      throw new WorkspaceMemberExistsError();
    }
    const added = { ...props, lastUsedAt: null };
    this.members.push(added);
    return added;
  }

  private find(props: {
    userId: string;
    workspaceId: string;
  }): WorkspaceMembership | undefined {
    return this.members.find(
      (member) =>
        member.userId === props.userId &&
        member.workspaceId === props.workspaceId,
    );
  }
}
