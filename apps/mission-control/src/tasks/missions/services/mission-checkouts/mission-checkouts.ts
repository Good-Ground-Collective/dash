import { z } from 'zod';

import { baseBranchSchema } from '#src/tasks/contracts/task-mission.ts';
import {
  MissionBaseBranchRequiredError,
  RepositoryRequiredError,
} from '#src/tasks/missions/errors.ts';
import type {
  RepositoryQuestion,
  WorkRepositories,
} from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import type { WorkspaceRepositories } from '#src/tasks/missions/services/workspace-repositories/workspace-repositories.ts';

const storedMissionCheckoutsPropsSchema = z.object({
  repositories: z.custom<Pick<WorkRepositories, 'choose'>>(),
  listed: z.custom<WorkspaceRepositories>(),
});

/** What a mission clones, and the branch it branches from and merges into. */
export interface MissionCheckout {
  repository: string | null;
  baseBranch: string;
}

export interface MissionCheckouts {
  /**
   * The mission's repository, as `WorkRepositories.choose` picks it, and its base branch: the one
   * asked for, else the repository's default branch. Rejects with `RepositoryRequiredError` for an
   * objective tracked elsewhere than GitHub with no repository, with `RepositoryUnavailableError`,
   * and with `MissionBaseBranchRequiredError` when no branch is asked for and no usable default
   * branch is known.
   *
   * A GitHub objective with no repository of its own and none picked gets `null`, because the web
   * app does not send a picked one yet
   * (https://github.com/Good-Ground-Collective/dash/issues/1746).
   */
  of(
    props: RepositoryQuestion & {
      objectiveId: string;
      baseBranch: string | undefined;
    },
  ): Promise<MissionCheckout>;
}

export class StoredMissionCheckouts implements MissionCheckouts {
  private readonly props: z.output<typeof storedMissionCheckoutsPropsSchema>;

  constructor(props: z.input<typeof storedMissionCheckoutsPropsSchema>) {
    this.props = storedMissionCheckoutsPropsSchema.parse(props);
  }

  async of(
    props: RepositoryQuestion & {
      objectiveId: string;
      baseBranch: string | undefined;
    },
  ): Promise<MissionCheckout> {
    const { workspaceId, objectiveId, objective, baseBranch } = props;
    const repository = await this.props.repositories.choose({
      ...props,
      asker: 'mission',
    });
    if (repository === null && objective.provider !== 'github') {
      throw new RepositoryRequiredError({ asker: 'mission', objectiveId });
    }

    return {
      repository,
      baseBranch:
        baseBranch ?? (await this.defaultBranchOf({ workspaceId, repository })),
    };
  }

  /** The default branch lands in a shell command, so it is held to the same shape as an asked one. */
  private async defaultBranchOf(props: {
    workspaceId: string;
    repository: string | null;
  }): Promise<string> {
    const { workspaceId, repository } = props;
    const listed =
      repository === null
        ? null
        : await this.props.listed.find({ workspaceId, fullName: repository });

    const branch = baseBranchSchema.safeParse(listed?.defaultBranch);
    if (!branch.success) {
      throw new MissionBaseBranchRequiredError();
    }
    return branch.data;
  }
}
