import { z } from 'zod';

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

/** A `workspace` row as Better Auth's memory adapter holds it. */
export interface MemoryWorkspaceRow {
  id: string;
  name: string;
}

/** A `workspaceMember` row as Better Auth's memory adapter holds it. */
export type MemoryMemberRow = WorkspaceMembership & { createdAt: Date };

/** The two tables, named as Better Auth names them. */
export interface MemoryWorkspaceTables {
  workspace: MemoryWorkspaceRow[];
  workspaceMember: MemoryMemberRow[];
}

const inMemoryWorkspacesPropsSchema = z.object({
  workspaces: z
    .custom<MemoryWorkspaceRow[]>((value) => Array.isArray(value))
    .optional(),
  members: z
    .custom<MemoryMemberRow[]>((value) => Array.isArray(value))
    .optional(),
  tables: z.custom<MemoryWorkspaceTables>().optional(),
});

/** The workspaces and memberships held in memory, listed in the order they were created. Given Better Auth's memory tables, it reads and writes those, as the Drizzle repository shares Postgres with it. */
export class InMemoryWorkspaces implements WorkspaceRepository {
  private readonly tables: MemoryWorkspaceTables;

  constructor(props: z.input<typeof inMemoryWorkspacesPropsSchema> = {}) {
    const parsed = inMemoryWorkspacesPropsSchema.parse(props);
    this.tables = parsed.tables ?? {
      workspace: parsed.workspaces ?? [],
      workspaceMember: parsed.members ?? [],
    };
  }

  /** Read through `tables` each time: Better Auth's memory adapter swaps a table's array when it commits a transaction. */
  private get workspaces(): MemoryWorkspaceRow[] {
    return this.tables.workspace;
  }

  private get members(): MemoryMemberRow[] {
    return this.tables.workspaceMember;
  }

  async ids(): Promise<string[]> {
    return this.workspaces.map(({ id }) => id).toSorted();
  }

  async listForPerson(props: { userId: string }): Promise<PersonWorkspace[]> {
    return this.workspaces.flatMap((workspace) => {
      const found = this.find({
        userId: props.userId,
        workspaceId: workspace.id,
      });
      return found === undefined
        ? []
        : [
            {
              id: workspace.id,
              name: workspace.name,
              role: found.role,
              lastUsedAt: found.lastUsedAt,
            },
          ];
    });
  }

  async memberIds(props: { workspaceId: string }): Promise<string[]> {
    return this.members
      .filter((member) => member.workspaceId === props.workspaceId)
      .map(({ userId }) => userId)
      .toSorted();
  }

  async membership(props: {
    userId: string;
    workspaceId: string;
  }): Promise<WorkspaceMembership | null> {
    const found = this.find(props);
    return found === undefined ? null : this.toMembership(found);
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
      createdAt: new Date(),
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
    const added = { ...props, lastUsedAt: null, createdAt: new Date() };
    this.members.push(added);
    return this.toMembership(added);
  }

  /** Takes the person out of the workspace, as leaving it does. Sessions that name it go on naming it. */
  removeMember(props: { userId: string; workspaceId: string }): void {
    const found = this.find(props);
    if (found !== undefined) {
      this.members.splice(this.members.indexOf(found), 1);
    }
  }

  async markUsed(props: {
    userId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const found = this.find(props);
    if (found === undefined) {
      return false;
    }
    found.lastUsedAt = new Date();
    return true;
  }

  private find(props: {
    userId: string;
    workspaceId: string;
  }): MemoryMemberRow | undefined {
    return this.members.find(
      (member) =>
        member.userId === props.userId &&
        member.workspaceId === props.workspaceId,
    );
  }

  private toMembership(row: MemoryMemberRow): WorkspaceMembership {
    return {
      workspaceId: row.workspaceId,
      userId: row.userId,
      role: row.role,
      lastUsedAt: row.lastUsedAt,
    };
  }
}
