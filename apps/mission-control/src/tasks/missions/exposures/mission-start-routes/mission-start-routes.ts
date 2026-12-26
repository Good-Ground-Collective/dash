import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import {
  missionStartBodySchema,
  missionStartConflictSchema,
  missionStartParamsSchema,
  startedMissionSchema,
} from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { MissionAlreadyRunningError } from '#src/tasks/missions/errors.ts';
import type { MissionStart } from '#src/tasks/missions/services/mission-start/mission-start.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const missionStartRoutesPropsSchema = z.object({
  missions: z.custom<MissionStart>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** `POST /objectives/:id/mission/start`: the signed-in person starts a mission on an initiative or epic. While one of theirs is unended, in any workspace, it answers 409 with that mission's thread and task, which they can stop from any workspace. */
export class MissionStartRoutes {
  private readonly missions: MissionStart;
  private readonly member: TaskMember;

  constructor(props: z.input<typeof missionStartRoutesPropsSchema>) {
    const parsed = missionStartRoutesPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/objectives/:id/mission/start',
      {
        config: RouteWrites.browser(),
        errorHandler: (error, _request, reply) => {
          if (error instanceof MissionAlreadyRunningError) {
            return reply.code(409).send({
              statusCode: error.statusCode,
              code: error.code,
              error: 'Conflict',
              message: error.message,
              threadId: error.threadId,
              taskId: error.taskId,
            });
          }
          throw error;
        },
        schema: {
          params: missionStartParamsSchema,
          body: missionStartBodySchema,
          response: {
            201: startedMissionSchema,
            409: missionStartConflictSchema,
          },
        },
      },
      async (request, reply) => {
        const started = await this.missions.start({
          ...request.body,
          ...(await this.member.of(request)),
          objectiveId: request.params.id,
        });
        return reply.code(201).send(started);
      },
    );
  }
}
