import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { DrizzleTaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  type BenchTaskQueue,
  LeasedBenchTaskQueue,
} from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  ListenedTaskChanges,
  type TaskChanges,
} from '#src/tasks/services/task-changes/task-changes.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import { DbosTaskSweepWorkflows } from '#src/tasks/services/task-sweep-workflows/task-sweep-workflows.ts';

const tasksModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  queue: z.custom<TaskQueue>(),
  benchQueue: z.custom<BenchTaskQueue>(),
  sweep: z.custom<TaskSweep>(),
  changes: z.custom<TaskChanges>(),
});

/**
 * Research tasks: questions a person queues to one of their own benches, where a full agent with a shell answers them. A bench takes a task under a claim that lapses unless it keeps renewing it, and Dash ends the task as `bench_lost` when it does not, never queueing it again, since the agent may already have changed things. Only the bench's owner may queue to it, and only a bench paired with `bench:tasks` may take tasks. `changes` tells every listener about each change to a task and each ending, so live events and open permission prompts follow tasks without these services knowing of them.
 */
export class TasksModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly queue: TaskQueue;
  readonly benchQueue: BenchTaskQueue;
  readonly changes: TaskChanges;
  private readonly workflows: DbosTaskSweepWorkflows;

  constructor(input: z.input<typeof tasksModulePropsSchema>) {
    const props = tasksModulePropsSchema.parse(input);
    this.queue = props.queue;
    this.benchQueue = props.benchQueue;
    this.changes = props.changes;
    this.workflows = new DbosTaskSweepWorkflows({ sweep: props.sweep });
    const benchRoutes = new BenchTaskRoutes({
      authentication: props.authentication,
      queue: props.benchQueue,
    });
    this.plugin = async (app) => {
      benchRoutes.register(app);
    };
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  /** Wires the module from what the composition root already holds. Tasks are stored in `database`, benches are read from their service accounts and call with keys `authentication` checks, and `sessionQuestions` closes the prompts of a task that ended. */
  static on(props: {
    database: Database;
    authentication: AgentAuthentication;
    sessionQuestions: SessionQuestions;
  }): TasksModule {
    const { database, authentication, sessionQuestions } = props;
    const threads = new DrizzleResearchThreadRepository({ database });
    const tasks = new DrizzleTaskRepository({ database });
    const settings = new DrizzleTaskSettingsRepository({ database });
    const principals = new DrizzleServicePrincipalRepository({ database });
    const changes = new ListenedTaskChanges();
    changes.listen(new TaskQuestionCloser({ questions: sessionQuestions }));
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });

    return new TasksModule({
      authentication,
      queue: new OwnedTaskQueue({
        benches: new PrincipalOwnedTaskBenches({
          principals,
          settings,
        }),
        threads,
        tasks,
        settings,
        announcements,
      }),
      benchQueue: new LeasedBenchTaskQueue({ tasks, announcements }),
      sweep: new EndingTaskSweep({ tasks, principals, announcements }),
      changes,
    });
  }
}
