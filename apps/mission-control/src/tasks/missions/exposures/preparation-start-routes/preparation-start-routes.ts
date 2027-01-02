import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import { missionStartParamsSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import {
  preparationChatSchema,
  preparationStartBodySchema,
} from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import type { PreparationStart } from '#src/tasks/missions/starts/services/preparation-start/preparation-start.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const preparationStartRoutesPropsSchema = z.object({
  preparations: z.custom<PreparationStart>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** `POST /objectives/:id/mission/prepare`: the signed-in person starts a chat that prepares an initiative or epic for a mission, answering 201. While the active workspace has an unended one for it, whoever started it, it answers 200 with that chat's thread and task. */
export class PreparationStartRoutes {
  private readonly preparations: PreparationStart;
  private readonly member: TaskMember;

  constructor(props: z.input<typeof preparationStartRoutesPropsSchema>) {
    const parsed = preparationStartRoutesPropsSchema.parse(props);
    this.preparations = parsed.preparations;
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/objectives/:id/mission/prepare',
      {
        config: RouteWrites.browser(),
        schema: {
          params: missionStartParamsSchema,
          body: preparationStartBodySchema,
          response: {
            200: preparationChatSchema,
            201: preparationChatSchema,
          },
        },
      },
      async (request, reply) => {
        const { kind, chat } = await this.preparations.start({
          ...request.body,
          ...(await this.member.of(request)),
          objectiveId: request.params.id,
        });
        return reply.code(kind === 'started' ? 201 : 200).send(chat);
      },
    );
  }
}
