import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';

/** Which repositories the agent's GitHub App has to cover for an objective. */
export class GithubCheckTargets {
  /**
   * The mission's repository, and for an initiative also the repositories of its open tickets and
   * its open epics, each once whatever its case, in order. An epic is checked against its own
   * repository or the picked one, even when a ticket of it lives in another.
   */
  static of(props: {
    objective: MissionObjective;
    repository: string | null;
  }): string[] {
    const { objective, repository } = props;
    const named =
      objective.level === 'initiative'
        ? objectiveRepositories.namedBy([
            ...objective.tickets,
            ...objective.epics,
          ])
        : [];
    const all = repository === null ? named : [...named, repository];

    const distinct = new Map(all.map((name) => [name.toLowerCase(), name]));
    return [...distinct.values()].toSorted();
  }
}
