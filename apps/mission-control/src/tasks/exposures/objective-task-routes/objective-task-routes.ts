import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  objectiveTasksParamsSchema,
  threadListSchema,
} from '#src/tasks/contracts/task-routes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import type { TaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import type { OwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';

const objectiveTaskRoutesPropsSchema = z.object({
  threads: z.custom<OwnedTaskThreads>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  agentNames: z.custom<TaskAgentNames>(),
});

/** `GET /objectives/:id/tasks`: the signed-in person's research threads linked to an initiative or epic, newest first, each with its latest task. Another person's threads never appear. */
export class ObjectiveTaskRoutes {
  private readonly threads: OwnedTaskThreads;
  private readonly owner: TaskOwner;
  private readonly agentNames: TaskAgentNames;

  constructor(props: z.input<typeof objectiveTaskRoutesPropsSchema>) {
    const parsed = objectiveTaskRoutesPropsSchema.parse(props);
    this.threads = parsed.threads;
    this.owner = new TaskOwner({ identity: parsed.identity });
    this.agentNames = parsed.agentNames;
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
        const ownerUserId = await this.owner.of(request);
        const listed = await this.threads.listForObjective({
          ownerUserId,
          objectiveId: request.params.id,
        });
        const agentNames = await this.agentNames.of({
          ownerUserId,
          tasks: listed.map((item) => item.latestTask),
        });
        return {
          threads: listed.map((item) =>
            TaskPresenter.threadSummary({ ...item, agentNames }),
          ),
        };
      },
    );
  }
}
