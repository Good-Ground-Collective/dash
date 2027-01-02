import { z } from 'zod';
import type { MissionReadiness } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { fallbackBranch } from '#lib/objectives/mission-start/mission-start-offers.ts';
import type { ListedRepository } from '#lib/repository-picker/repository-choices.ts';

export const missionRepositoryChoicePropsSchema = z.object({
  repositories: z.custom<ListedRepository[] | null>(),
  baseBranch: z.string().describe('The branch while no repository is picked.'),
});

export type MissionRepositoryChoiceProps = z.input<
  typeof missionRepositoryChoicePropsSchema
>;

/** The repository a person picks for an objective that has none of its own. */
export class MissionRepositoryChoiceSvelte {
  /**
   * The repositories to offer first while the person has to pick one, `null` while the objective
   * has its own or Mission Control hasn't said it has none.
   */
  suggested = $state<string[] | null>(null);
  private picked = $state('');
  private readonly props: z.output<typeof missionRepositoryChoicePropsSchema>;

  constructor(props: MissionRepositoryChoiceProps) {
    this.props = missionRepositoryChoicePropsSchema.parse(props);
  }

  /** `''` while none is picked. */
  get repository(): string {
    return this.picked;
  }

  /** Whether one has to be picked and none is. */
  get missing(): boolean {
    return this.suggested !== null && this.picked === '';
  }

  /**
   * Takes what an answer that arrived says of preparing. Preparing need not help, and the work
   * may be tracked anywhere. Older Mission Control says too little to ask for a pick.
   */
  take(preparation: MissionReadiness['preparation']): void {
    this.suggested =
      preparation !== undefined &&
      'repository' in preparation &&
      preparation.repository === null
        ? preparation.suggestedRepositories
        : null;
  }

  /**
   * The base branch that follows a newly picked repository, its default branch, or the one for no
   * pick. `null` when that repository was already picked, so that a typed branch is left alone.
   */
  pick(repository: string): string | null {
    if (repository === this.picked) return null;
    this.picked = repository;
    if (repository === '') return this.props.baseBranch;
    const listed = this.props.repositories?.find(
      ({ fullName }) => fullName === repository,
    );
    return listed?.defaultBranch ?? fallbackBranch;
  }
}
