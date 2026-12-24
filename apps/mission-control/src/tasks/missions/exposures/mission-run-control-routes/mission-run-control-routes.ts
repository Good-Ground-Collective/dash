import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { taskParamsSchema } from '#src/tasks/contracts/task-routes.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import type { MissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';

const missionRunControlRoutesPropsSchema = z.object({
  controls: z.custom<MissionRunControls>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * `POST /api/tasks/:taskId/pause`, `/resume` and `/stop`, for the signed-in owner of a mission.
 * Each answers 202: a mission on a bench takes the control up when its bench next reads its
 * messages. It answers 404 for a task that is not the person's, and 409 for one that runs no
 * mission or has ended. A pause or resume of a mission already asked to stop answers 202 and
 * records nothing.
 */
export class MissionRunControlRoutes {
  private readonly controls: MissionRunControls;
  private readonly owner: TaskOwner;

  constructor(props: z.input<typeof missionRunControlRoutesPropsSchema>) {
    const parsed = missionRunControlRoutesPropsSchema.parse(props);
    this.controls = parsed.controls;
    this.owner = new TaskOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    for (const control of ['pause', 'resume', 'stop'] as const) {
      app.post(
        `/api/tasks/:taskId/${control}`,
        {
          config: RouteWrites.browser(),
          schema: { params: taskParamsSchema },
        },
        async (request, reply) => {
          await this.controls[control]({
            ownerUserId: await this.owner.of(request),
            taskId: request.params.taskId,
          });
          return reply.code(202).send();
        },
      );
    }
  }
}
