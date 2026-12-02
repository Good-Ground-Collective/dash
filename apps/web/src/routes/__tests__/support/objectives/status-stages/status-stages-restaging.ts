import type {
  StubObjective,
  StubStage,
  StubTask,
  TaskRestager,
} from '#support/objectives/stub-objective-types.ts';

type StubProgress = NonNullable<StubObjective['progress']>;

/** What changing the stage mapping does to the stub’s tasks and to the epic progress counted from them. */
export class StatusStagesRestaging {
  /** The tracker’s own name for the task’s status, “To do” or “Done” when the task names none. */
  static statusNameOf(task: StubTask): string {
    return task.status ?? (task.closed === true ? 'Done' : 'To do');
  }

  /** The stage Dash’s default rules give the task. */
  static defaultStageOf(task: StubTask): StubStage {
    return task.stage ?? (task.closed === true ? 'done' : 'todo');
  }

  /** The stage Objectives shows for the task. A closed task keeps the stage its tracker closed it in. */
  static stageOf(props: {
    task: StubTask;
    restage?: TaskRestager | undefined;
  }): StubStage {
    const stage = StatusStagesRestaging.defaultStageOf(props.task);
    if (props.task.closed === true || props.restage === undefined) {
      return stage;
    }
    return props.restage({
      statusName: StatusStagesRestaging.statusNameOf(props.task),
      stage,
    });
  }

  /** The objective as Mission Control sends it, with its tracker progress counted by the stages the person’s mapping gives its tasks. */
  static restaged<T extends { progress: object }>(props: {
    item: StubObjective;
    restage: TaskRestager;
    wired: T;
  }): T {
    const { item, restage, wired } = props;
    return item.progress === null
      ? wired
      : {
          ...wired,
          progress: StatusStagesRestaging.trackerProgress({
            item,
            progress: item.progress,
            restage,
          }),
        };
  }

  /** The tracker’s progress for the epic as Mission Control sends it, with review and doing counted as zero when the item gives none. */
  static trackerProgress(props: {
    item: StubObjective;
    progress: StubProgress;
    restage?: TaskRestager | undefined;
  }) {
    return {
      source: 'tracker',
      ...StatusStagesRestaging.progress(props),
    };
  }

  /** The epic’s counts with each listed task that moved stage counted where it now sits. Work that moves into Won’t do leaves the total, and work that leaves it joins. */
  static progress(props: {
    item: StubObjective;
    progress: StubProgress;
    restage?: TaskRestager | undefined;
  }): StubProgress {
    const counts = {
      done: props.progress.done,
      review: props.progress.review ?? 0,
      doing: props.progress.doing ?? 0,
      total: props.progress.total,
    };
    for (const task of props.item.tasks ?? []) {
      const before = StatusStagesRestaging.defaultStageOf(task);
      const after = StatusStagesRestaging.stageOf({
        task,
        restage: props.restage,
      });
      if (before !== after) {
        StatusStagesRestaging.move({ counts, before, after });
      }
    }
    return counts;
  }

  private static move(props: {
    counts: { done: number; review: number; doing: number; total: number };
    before: StubStage;
    after: StubStage;
  }): void {
    const { counts, before, after } = props;
    if (before === 'done' || before === 'review' || before === 'doing') {
      counts[before] -= 1;
    }
    if (after === 'done' || after === 'review' || after === 'doing') {
      counts[after] += 1;
    }
    if (after === 'wont_do') {
      counts.total -= 1;
    }
    if (before === 'wont_do') {
      counts.total += 1;
    }
  }
}
