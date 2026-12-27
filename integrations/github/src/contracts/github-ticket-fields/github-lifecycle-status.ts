import { stageMapping, type WorkItemStage } from '@dash/integrations-core';

const lifecycle: readonly WorkItemStage[] = [
  'todo',
  'doing',
  'review',
  'verification',
  'done',
  'wont_do',
];

/** Picks the status further along the lifecycle from a ticket's `status:` labels and its project Status. */
export class GithubLifecycleStatus {
  /**
   * The furthest lifecycle rank a `status:` label may claim. Labels cap at verification because
   * an open issue never reads done or won't do from a label.
   */
  private static get furthestLabelRank(): number {
    return lifecycle.indexOf('verification');
  }

  /**
   * For an open issue: the project Status, or the furthest-along `status:` label when that is
   * further along than the project Status (todo < in progress < in review < verification).
   * Labels ranking done or won't do (`status:closed`, `status:done`, `status:wont-do`,
   * `status:duplicate`) are ignored, since only closing the issue finishes it. A tie keeps the
   * project Status, and a ticket with no usable label keeps it unchanged, null included.
   *
   * Limit: the label-versus-project-Status ranking uses the default stage mapping
   * (`stageMapping`) and does not see the owner's Settings stage overrides. A custom project
   * Status the owner maps to a later stage (say "UAT" mapped to Review) ranks by its default
   * stage, so it can lose to an earlier-ranked `status:` label. Honouring the overrides needs
   * the comparison to run after Mission Control applies them.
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

  /**
   * The suffix as a display name: its first letter uppercased. An all-caps
   * suffix such as `IN_REVIEW` reads in sentence case, and any other casing is
   * kept as the label's author wrote it, so `QA` reads "Qa" while
   * `In Progress` stays "In Progress".
   */
  private static capitalised(suffix: string): string {
    const rest = suffix.slice(1);
    const shouted = suffix === suffix.toUpperCase();
    return `${suffix.charAt(0).toUpperCase()}${shouted ? rest.toLowerCase() : rest}`;
  }
}
