import type { WorkspaceRepositories } from '#src/tasks/missions/services/workspace-repositories/workspace-repositories.ts';

/** Connections that list the named repositories, each with the default branch `main`. */
export class ListedRepositories {
  static of(names: string[]): WorkspaceRepositories {
    return {
      find: async ({ fullName }) => {
        const listed = names.find(
          (name) => name.toLowerCase() === fullName.toLowerCase(),
        );
        return listed === undefined
          ? null
          : { fullName: listed, defaultBranch: 'main' };
      },
    };
  }
}
