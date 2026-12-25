import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** The members of every workspace, unless the lookup is set to fail. */
export class SwitchableMembers implements Pick<
  WorkspaceRepository,
  'memberIds'
> {
  failure: Error | null = null;
  private readonly userIds: readonly string[];

  constructor(props: { userIds: readonly string[] }) {
    this.userIds = props.userIds;
  }

  async memberIds(): Promise<string[]> {
    if (this.failure !== null) {
      throw this.failure;
    }
    return [...this.userIds];
  }
}
