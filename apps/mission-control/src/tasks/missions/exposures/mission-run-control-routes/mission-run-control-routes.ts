import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { taskParamsSchema } from '#src/tasks/contracts/task-routes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import { TaskViewer } from '#src/tasks/exposures/task-routes/task-viewer.ts';
import type { MissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const missionRunControlRoutesPropsSchema = z.object({
  controls: z.custom<MissionRunControls>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `POST /api/tasks/:taskId/pause`, `/resume` and `/stop`, for a member of a mission's workspace.
 * Each answers 202: a mission on a bench takes the control up when its bench next reads its
 * messages. It answers 404 for a task the person can't reach, and 409 for one that runs no mission
 * or has ended. Pause and resume are scoped to their active workspace, so a task of another one
 * answers 404, and a person with no active workspace gets 409. A stop also reaches a mission the
 * person started, from any workspace and with none, so they can always stop their own work. A pause
 * or resume of a mission already asked to stop answers 202 and records nothing. A resume by someone
 * else after the starter left the workspace answers 409 `TASK_STARTER_LEFT`.
 */
export class MissionRunControlRoutes {
  private readonly controls: MissionRunControls;
  private readonly viewer: TaskViewer;
  private readonly member: TaskMember;

  constructor(props: z.input<typeof missionRunControlRoutesPropsSchema>) {
    const parsed = missionRunControlRoutesPropsSchema.parse(props);
    this.controls = parsed.controls;
    this.viewer = new TaskViewer(parsed);
    this.member = new TaskMember(parsed);
  }

  register(app: ZodFastifyInstance): void {
    for (const control of ['pause', 'resume'] as const) {
      this.route(app, control, async (request, taskId) =>
        this.controls[control]({
          ...(await this.member.of(request)),
          taskId,
        }),
      );
    }
    this.route(app, 'stop', async (request, taskId) =>
      this.controls.stop({
        ...(await this.viewer.of(request)),
        taskId,
      }),
    );
  }

  private route(
    app: ZodFastifyInstance,
    control: 'pause' | 'resume' | 'stop',
    write: (request: FastifyRequest, taskId: string) => Promise<void>,
  ): void {
    app.post(
      `/api/tasks/:taskId/${control}`,
      {
        config: RouteWrites.browser(),
        schema: { params: taskParamsSchema },
      },
      async (request, reply) => {
        await write(request, request.params.taskId);
        return reply.code(202).send();
      },
    );
  }
}
