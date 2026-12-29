import type { WorkspaceMembership } from '#src/workspaces/contracts/workspace.ts';
import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** Everyone is a member of every workspace, until a test has them leave one. */
export class DepartableMembers implements Pick<
  WorkspaceRepository,
  'membership' | 'ids'
> {
  private readonly departed = new Set<string>();

  async ids(): Promise<string[]> {
    return [];
  }

  async membership(props: {
    userId: string;
    workspaceId: string;
  }): Promise<WorkspaceMembership | null> {
    return this.departed.has(this.key(props))
      ? null
      : { ...props, role: workspaceRoleSchema.enum.member, lastUsedAt: null };
  }

  leave(props: { userId: string; workspaceId: string }): void {
    this.departed.add(this.key(props));
  }

  rejoin(props: { userId: string; workspaceId: string }): void {
    this.departed.delete(this.key(props));
  }

  private key(props: { userId: string; workspaceId: string }): string {
    return `${props.workspaceId}:${props.userId}`;
  }
}
