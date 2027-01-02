import type { Repository } from '@dash/integrations-core';
import { z } from 'zod';

import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';

const connectedWorkspaceRepositoriesPropsSchema = z.object({
  connections: z.custom<Pick<ConnectionRepository, 'listOwned'>>(),
});

export type WorkspaceRepository = Pick<
  Repository,
  'fullName' | 'defaultBranch'
>;

export interface WorkspaceRepositories {
  /**
   * The unarchived repository named `fullName`, in any case, that an unsuspended GitHub
   * connection the workspace owns lists, or `null` when none does.
   */
  find(props: {
    workspaceId: string;
    fullName: string;
  }): Promise<WorkspaceRepository | null>;
}

/** Reads the repositories stored with the workspace's connections. */
export class ConnectedWorkspaceRepositories implements WorkspaceRepositories {
  private readonly props: z.output<
    typeof connectedWorkspaceRepositoriesPropsSchema
  >;

  constructor(
    props: z.input<typeof connectedWorkspaceRepositoriesPropsSchema>,
  ) {
    this.props = connectedWorkspaceRepositoriesPropsSchema.parse(props);
  }

  async find(props: {
    workspaceId: string;
    fullName: string;
  }): Promise<WorkspaceRepository | null> {
    const connections = await this.props.connections.listOwned({
      provider: 'github',
      workspaceId: props.workspaceId,
    });

    const listed = connections
      .filter((connection) => !connection.suspended)
      .flatMap((connection) => connection.repositories)
      .find(
        (candidate) =>
          !candidate.archived &&
          candidate.fullName.toLowerCase() === props.fullName.toLowerCase(),
      );
    return listed === undefined
      ? null
      : { fullName: listed.fullName, defaultBranch: listed.defaultBranch };
  }
}
