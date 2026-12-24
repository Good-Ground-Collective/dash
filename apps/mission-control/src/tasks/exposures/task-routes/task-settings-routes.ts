import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  saveTaskSettingsBodySchema,
  taskBenchesSchema,
  taskSettingsSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { OwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';

const taskSettingsRoutesPropsSchema = z.object({
  settings: z.custom<OwnedTaskSettings>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For the signed-in person: `GET`/`PUT /api/tasks/settings`, the default bench tasks go to, each
 * bench's task limits in minutes (5 to 480 for a task and a chat's silence, 1 to 120 for a chat's
 * idle wait) and its slots (1 to 32), and `GET /api/tasks/benches`, their own benches with whether
 * each can take a task and how full its slots are. A bench that is not theirs answers 404, and one
 * not paired for tasks answers 422 `TASK_BENCH_NOT_PAIRED`.
 */
export class TaskSettingsRoutes {
  private readonly settings: OwnedTaskSettings;
  private readonly benchPicker: TaskBenchPicker;
  private readonly owner: TaskOwner;

  constructor(props: z.input<typeof taskSettingsRoutesPropsSchema>) {
    const parsed = taskSettingsRoutesPropsSchema.parse(props);
    this.settings = parsed.settings;
    this.benchPicker = parsed.benchPicker;
    this.owner = new TaskOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/settings',
      { schema: { response: { 200: taskSettingsSchema } } },
      async (request) =>
        this.settings.read({ ownerUserId: await this.owner.of(request) }),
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
          ownerUserId: await this.owner.of(request),
          defaultBenchId: request.body.defaultBenchId,
          benches: request.body.benches,
        }),
    );

    app.get(
      '/api/tasks/benches',
      { schema: { response: { 200: taskBenchesSchema } } },
      async (request) => ({
        benches: await this.benchPicker.list({
          ownerUserId: await this.owner.of(request),
        }),
      }),
    );
  }
}
