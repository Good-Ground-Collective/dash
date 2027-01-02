import { z } from 'zod';

import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import { githubFailureSchema } from '#src/agent-profiles/definitions/github-failure/github-failure.ts';
import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  GithubUnreachableError,
} from '#src/agent-profiles/errors.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type { RepositoryAsker } from '#src/tasks/missions/contracts/repository-asker.ts';
import type { ResolvedRepository } from '#src/tasks/missions/contracts/resolved-repository.ts';
import {
  RepositoryNotCoveredError,
  RepositoryUnavailableError,
} from '#src/tasks/missions/errors.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';
import type { WorkspaceRepositories } from '#src/tasks/missions/services/workspace-repositories/workspace-repositories.ts';

const checkedWorkRepositoriesPropsSchema = z.object({
  listed: z.custom<WorkspaceRepositories>(),
  grants: z.custom<AgentGithubGrants>(),
});

/** What decides the repository of an objective's work. */
export interface RepositoryQuestion {
  workspaceId: string;
  objective: MissionObjective;
  picked: string | undefined;
}

export interface WorkRepositories {
  /**
   * The objective's own repository, or the one its open epics share, and the picked one is then
   * not looked at. Otherwise the picked one, spelled as the workspace's GitHub connection lists
   * it.
   */
  resolve(question: RepositoryQuestion): Promise<ResolvedRepository>;
  /**
   * As `resolve`, with `null` for none. Rejects with `RepositoryUnavailableError` for a picked
   * repository the workspace cannot use.
   */
  usableOrNull(
    question: RepositoryQuestion & { asker: RepositoryAsker },
  ): Promise<string | null>;
  /**
   * Rejects with `AgentGithubAppNotConnectedError`, `AgentGithubAppRefusedError` or
   * `RepositoryNotCoveredError` for the agent's GitHub App, with `GithubUnreachableError` when
   * reading its grant fails with an HTTP status, and with any other failure of that read
   * unchanged.
   */
  requireCovered(props: {
    asker: RepositoryAsker;
    workspaceId: string;
    agentId: string;
    repository: string;
  }): Promise<void>;
}

/** Chooses among the workspace's connected repositories and checks the agent's App. */
export class CheckedWorkRepositories implements WorkRepositories {
  private readonly props: z.output<typeof checkedWorkRepositoriesPropsSchema>;

  constructor(props: z.input<typeof checkedWorkRepositoriesPropsSchema>) {
    this.props = checkedWorkRepositoriesPropsSchema.parse(props);
  }

  async resolve(question: RepositoryQuestion): Promise<ResolvedRepository> {
    const { workspaceId, objective, picked } = question;
    const own = objectiveRepositories.choiceFor(objective).repository;
    if (own !== null) {
      return { kind: 'usable', repository: own };
    }
    if (picked === undefined) {
      return { kind: 'none' };
    }

    const listed = await this.props.listed.find({
      workspaceId,
      fullName: picked,
    });
    return listed === null
      ? { kind: 'unavailable', repository: picked }
      : { kind: 'usable', repository: listed.fullName };
  }

  async usableOrNull(
    question: RepositoryQuestion & { asker: RepositoryAsker },
  ): Promise<string | null> {
    const resolved = await this.resolve(question);
    if (resolved.kind === 'unavailable') {
      throw new RepositoryUnavailableError({
        asker: question.asker,
        repository: resolved.repository,
      });
    }
    return resolved.kind === 'usable' ? resolved.repository : null;
  }

  async requireCovered(props: {
    asker: RepositoryAsker;
    workspaceId: string;
    agentId: string;
    repository: string;
  }): Promise<void> {
    const { asker, workspaceId, agentId: agentProfileId, repository } = props;
    const grant = await this.grantOf({ workspaceId, agentProfileId });
    if (grant.state === 'not_connected') {
      throw new AgentGithubAppNotConnectedError({ agentProfileId });
    }
    if (grant.state === 'broken') {
      throw new AgentGithubAppRefusedError({
        agentProfileId,
        reason: grant.reason,
      });
    }

    const covered = grant.repositories.some(
      (candidate) => candidate.toLowerCase() === repository.toLowerCase(),
    );
    if (!covered) {
      throw new RepositoryNotCoveredError({ asker, repository });
    }
  }

  private async grantOf(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AgentGithubGrant> {
    try {
      return await this.props.grants.of(props);
    } catch (error) {
      if (githubFailureSchema.safeParse(error).success) {
        throw new GithubUnreachableError({ cause: error });
      }
      throw error;
    }
  }
}
