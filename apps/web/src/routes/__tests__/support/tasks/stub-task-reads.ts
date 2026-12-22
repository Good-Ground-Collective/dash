import { StubObjectiveLinks } from '#support/tasks/stub-objective-links.ts';
import type { StubBench } from '#support/tasks/stub-task-benches.ts';
import type { StubBenchLimits } from '#support/tasks/stub-task-settings.ts';
import type { StubTask, StubThread } from '#support/tasks/stub-task-threads.ts';

export const threadPath =
  /^\/api\/tasks\/threads\/(?<id>[\w-]+)(?:\/(?<action>follow-ups|answered))?$/u;

export interface StubReadAnswer {
  status: number;
  body: object;
}

/** The stub's `GET` task routes: benches, settings, a status's threads, one thread, and an objective's threads, each thread listed with its latest task. */
export class StubTaskReads {
  static answer(props: {
    pathname: string;
    query: URLSearchParams;
    benches: StubBench[];
    defaultBenchId: string | null;
    limits: StubBenchLimits[];
    threads: StubThread[];
    tasks: StubTask[];
    links: StubObjectiveLinks;
  }): StubReadAnswer {
    const { pathname, threads, tasks } = props;
    const objectiveId = StubObjectiveLinks.objectiveIn(pathname);
    if (objectiveId !== null) {
      const linked = props.links.threadsOf({ objectiveId, threads });
      return {
        status: 200,
        body: { threads: StubTaskReads.withLatest(linked, tasks) },
      };
    }
    if (pathname === '/api/tasks/benches') {
      return { status: 200, body: { benches: props.benches } };
    }
    if (pathname === '/api/tasks/settings') {
      return {
        status: 200,
        body: { defaultBenchId: props.defaultBenchId, benches: props.limits },
      };
    }
    if (pathname === '/api/tasks/threads') {
      const status = props.query.get('status');
      const listed = threads
        .filter((thread) => status === null || thread.status === status)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        status: 200,
        body: { threads: StubTaskReads.withLatest(listed, tasks) },
      };
    }
    const id = threadPath.exec(pathname)?.groups?.['id'];
    const thread = threads.find((one) => one.id === id);
    if (thread === undefined) {
      return { status: 404, body: { code: 'TASK_NOT_FOUND' } };
    }
    return {
      status: 200,
      body: { thread, tasks: tasks.filter((task) => task.threadId === id) },
    };
  }

  private static withLatest(threads: StubThread[], tasks: StubTask[]) {
    return threads.map((thread) => ({
      ...thread,
      latestTask:
        tasks.filter((task) => task.threadId === thread.id).at(-1) ?? null,
    }));
  }
}
