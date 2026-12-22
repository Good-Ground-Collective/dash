import { stageMapping, type WorkItemStage } from '@dash/integrations-core';

const lifecycle: readonly WorkItemStage[] = [
  'todo',
  'doing',
  'review',
  'done',
  'wont_do',
];

/** Picks the status further along the lifecycle from a ticket's `status:` labels and its project Status. */
export class GithubLifecycleStatus {
  /**
   * The furthest lifecycle rank a `status:` label may claim. Labels cap at review because an open
   * issue never reads done or won't do from a label.
   */
  private static get furthestLabelRank(): number {
    return lifecycle.indexOf('review');
  }

  /**
   * For an open issue: the project Status, or the furthest-along `status:` label when that is
   * further along than the project Status (todo < in progress < in review). Labels ranking done
   * or won't do (`status:closed`, `status:done`, `status:wont-do`, `status:duplicate`) are
   * ignored, since only closing the issue finishes it. A tie keeps the project Status, and a
   * ticket with no usable label keeps it unchanged, null included.
   */
  static furthest(props: {
    projectStatus: string | null;
    statusLabels: readonly string[];
  }): string | null {
    const { projectStatus } = props;
    const furthestLabelRank = GithubLifecycleStatus.furthestLabelRank;
    const labelled = props.statusLabels
      .map((suffix) => GithubLifecycleStatus.capitalised(suffix))
      .map((name) => ({ name, rank: GithubLifecycleStatus.rankOf(name) }))
      .filter(({ rank }) => rank <= furthestLabelRank)
      .toSorted((left, right) => right.rank - left.rank)
      .at(0);
    if (labelled === undefined) {
      return projectStatus;
    }
    const projectRank =
      projectStatus === null ? -1 : GithubLifecycleStatus.rankOf(projectStatus);
    return labelled.rank > projectRank ? labelled.name : projectStatus;
  }

  private static rankOf(name: string): number {
    return lifecycle.indexOf(stageMapping.stageOf({ name, category: null }));
  }

  private static capitalised(suffix: string): string {
    return `${suffix.charAt(0).toUpperCase()}${suffix.slice(1).toLowerCase()}`;
  }
}
