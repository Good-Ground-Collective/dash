import type { MissionReadinessReport } from '#src/tasks/missions/contracts/mission-readiness.ts';

/** The repository the objective gives its work, or else what to choose from. */
export type RepositoryChoice = Pick<
  MissionReadinessReport['preparation'],
  'repository' | 'suggestedRepositories'
>;
