import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  DbosWorkflowRuntime,
  type WorkflowRuntime,
} from '#src/platform/services/workflows/workflow-runtime.ts';
import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { TaskBenchPrincipals } from '#src/tasks/__tests__/support/services/task-bench-principals.ts';
import { taskEpoch } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { EndingTaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';
import {
  DbosTaskSweepWorkflows,
  taskSweepScheduleName,
} from '#src/tasks/services/task-sweep-workflows/task-sweep-workflows.ts';

const taskSweepOnDbosPropsSchema = z.object({
  serverUrl: z.string().min(1),
  name: z.string().min(1),
});

/**
 * The task sweep on the real DBOS runtime over a migrated database of its own. Its schedule is paused, so ticks run only when a test backfills one at a time of its choosing.
 */
export class TaskSweepOnDbos {
  readonly heard = new RecordedTaskChanges();
  private store: TasksDatabase | undefined;
  private runtime: WorkflowRuntime | undefined;

  private readonly props: z.output<typeof taskSweepOnDbosPropsSchema>;

  constructor(props: z.input<typeof taskSweepOnDbosPropsSchema>) {
    this.props = taskSweepOnDbosPropsSchema.parse(props);
  }

  get database(): TasksDatabase {
    if (this.store === undefined) {
      throw new TypeError('Launch the task sweep before reading its database');
    }
    return this.store;
  }

  async launch(): Promise<void> {
    const store = await TasksDatabase.open(this.props);
    this.store = store;
    const changes = new ListenedTaskChanges();
    changes.listen(this.heard);
    const workflows = new DbosTaskSweepWorkflows({
      sweep: new EndingTaskSweep({
        tasks: store.tasks,
        chatTasks: store.chatTasks,
        messages: store.chatMessages,
        principals: new TaskBenchPrincipals(),
        announcements: new ThreadedTaskAnnouncements({
          threads: store.threads,
          changes,
        }),
      }),
    });
    workflows.registerWorkflows();

    const url = new URL(this.props.serverUrl);
    url.pathname = `/${this.props.name}`;
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await workflows.activate();
    await DBOS.pauseSchedule(taskSweepScheduleName);
  }

  /** Starts a test with no rows and answers the moment it starts at. DBOS keeps a tick's workflow by its time, so each test takes a minute no earlier run used, or a tick would answer with the result of that run. */
  async begin(): Promise<Date> {
    this.heard.changes.length = 0;
    this.heard.endings.length = 0;
    await this.store?.reset();
    await this.store?.claudeTokens.holdOwnTokens();
    const minutes = 1 + Math.floor(Math.random() * 1_000_000);
    return new Date(taskEpoch.getTime() + minutes * 60_000);
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
    await this.store?.close();
  }

  /** Runs the schedule's tick for the minute at `at` through DBOS and waits for it to finish. */
  async tick(at: Date): Promise<void> {
    const handles = await DBOS.backfillSchedule(
      taskSweepScheduleName,
      new Date(at.getTime() - 1000),
      new Date(at.getTime() + 1000),
    );
    await Promise.all(handles.map((handle) => handle.getResult()));
  }
}
