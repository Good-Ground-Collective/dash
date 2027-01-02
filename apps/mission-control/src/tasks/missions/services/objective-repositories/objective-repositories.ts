import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { HeldEpic } from '#src/objectives/contracts/held-objective.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type { MissionReadinessReport } from '#src/tasks/missions/contracts/mission-readiness.ts';
import { GithubIssueReference } from '#src/tasks/missions/definitions/github-issue-reference/github-issue-reference.ts';

/** Where a preparation chat works, or else what to choose from. */
export type PreparationRepositoryChoice = Pick<
  MissionReadinessReport['preparation'],
  'repository' | 'suggestedRepositories'
>;

export interface ObjectiveRepositories {
  /**
   * An epic's own repository, or the one an initiative's open epics share. Without one, the
   * repository is null and the open epics' repositories are suggested. A Jira objective has
   * neither.
   */
  forPreparation(objective: MissionObjective): PreparationRepositoryChoice;
  /** The repository the objective's own URL names, null where it names none. */
  own(objective: MissionObjective): string | null;
  /** The repositories the open ones of `items` live in, distinct and sorted. */
  namedBy(items: readonly Pick<HeldEpic, 'url' | 'state'>[]): string[];
}

/** Reads repositories from the URLs the tracker gave the objective and its work. */
export class UrlObjectiveRepositories implements ObjectiveRepositories {
  forPreparation(objective: MissionObjective): PreparationRepositoryChoice {
    if (objective.level === 'epic') {
      return { repository: this.own(objective), suggestedRepositories: [] };
    }

    const named = this.namedBy(objective.epics);
    const [shared = null] = named.length === 1 ? named : [];

    return {
      repository: shared,
      suggestedRepositories: shared === null ? named : [],
    };
  }

  own(objective: MissionObjective): string | null {
    const scope = ObjectiveMissionScope.of(objective);
    return scope?.repository ?? null;
  }

  namedBy(items: readonly Pick<HeldEpic, 'url' | 'state'>[]): string[] {
    const named = items
      .filter(({ state }) => state === 'open')
      .flatMap(({ url }) => GithubIssueReference.of(url)?.repository ?? []);

    return [...new Set(named)].toSorted();
  }
}

export const objectiveRepositories: ObjectiveRepositories =
  new UrlObjectiveRepositories();
