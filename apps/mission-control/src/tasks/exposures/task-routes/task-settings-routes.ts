import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  saveTaskSettingsBodySchema,
  taskBenchesSchema,
  taskSettingsSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { OwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskSettingsRoutesPropsSchema = z.object({
  settings: z.custom<OwnedTaskSettings>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * For the signed-in person: `GET`/`PUT /api/tasks/settings`, the default bench their tasks go to in
 * their active workspace, and each of its benches' task limits in minutes (5 to 480 for a task and a
 * chat's silence, 1 to 120 for a chat's idle wait) and slots (1 to 32), which bind every member's
 * work on the bench, and `GET /api/tasks/benches`, the workspace's benches with whether each can
 * take a task and how full its slots are. A bench that is not one of those answers 404, and one not
 * paired for tasks answers 422 `TASK_BENCH_NOT_PAIRED` as a default.
 */
export class TaskSettingsRoutes {
  private readonly settings: OwnedTaskSettings;
  private readonly benchPicker: TaskBenchPicker;
  private readonly member: TaskMember;

  constructor(props: z.input<typeof taskSettingsRoutesPropsSchema>) {
    const parsed = taskSettingsRoutesPropsSchema.parse(props);
    this.settings = parsed.settings;
    this.benchPicker = parsed.benchPicker;
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/settings',
      { schema: { response: { 200: taskSettingsSchema } } },
      async (request) => this.settings.read(await this.member.of(request)),
    );

    app.put(
      '/api/tasks/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          body: saveTaskSettingsBodySchema,
          response: { 200: taskSettingsSchema },
        },
      },
      async (request) =>
        this.settings.save({
          ...(await this.member.of(request)),
          defaultBenchId: request.body.defaultBenchId,
          benches: request.body.benches,
        }),
    );

    app.get(
      '/api/tasks/benches',
      { schema: { response: { 200: taskBenchesSchema } } },
      async (request) => ({
        benches: await this.benchPicker.list(await this.member.of(request)),
      }),
    );
  }
}
