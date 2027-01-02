import type { MissionReadinessReport } from '#src/tasks/missions/contracts/mission-readiness.ts';

/** Where a preparation chat works, or else what to choose from. */
export type PreparationRepositoryChoice = Pick<
  MissionReadinessReport['preparation'],
  'repository' | 'suggestedRepositories'
>;
