import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  objectiveTasksParamsSchema,
  threadListSchema,
} from '#src/tasks/contracts/task-routes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import type { TaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import type { OwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const objectiveTaskRoutesPropsSchema = z.object({
  threads: z.custom<OwnedTaskThreads>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  factsLookup: z.custom<TaskViewFactsLookup>(),
});

/** `GET /objectives/:id/tasks`: the signed-in person's research threads linked to an initiative or epic, newest first, each with its latest task. Another person's threads never appear. */
export class ObjectiveTaskRoutes {
  private readonly threads: OwnedTaskThreads;
  private readonly member: TaskMember;
  private readonly factsLookup: TaskViewFactsLookup;

  constructor(props: z.input<typeof objectiveTaskRoutesPropsSchema>) {
    const parsed = objectiveTaskRoutesPropsSchema.parse(props);
    this.threads = parsed.threads;
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.factsLookup = parsed.factsLookup;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id/tasks',
      {
        schema: {
          params: objectiveTasksParamsSchema,
          response: { 200: threadListSchema },
        },
      },
      async (request) => {
        const { ownerUserId, workspaceId } = await this.member.of(request);
        const listed = await this.threads.listForObjective({
          ownerUserId,
          objectiveId: request.params.id,
        });
        const facts = await this.factsLookup.of({
          workspaceId,
          tasks: listed.map((item) => item.latestTask),
        });
        return {
          threads: listed.map((item) =>
            TaskPresenter.threadSummary({ ...item, facts }),
          ),
        };
      },
    );
  }
}
