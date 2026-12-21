import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  taskBenchesSchema,
  taskSettingsSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';

const taskSettingsRoutesPropsSchema = z.object({
  queue: z.custom<TaskQueue>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For the signed-in person: `GET`/`PUT /api/tasks/settings`, the default bench tasks go to, and
 * `GET /api/tasks/benches`, their own benches with whether each can take a task. A bench that is
 * not theirs answers 404, and one not paired for tasks answers 422 `TASK_BENCH_NOT_PAIRED`.
 */
export class TaskSettingsRoutes {
  private readonly queue: TaskQueue;
  private readonly benchPicker: TaskBenchPicker;
  private readonly owner: TaskOwner;

  constructor(props: z.input<typeof taskSettingsRoutesPropsSchema>) {
    const parsed = taskSettingsRoutesPropsSchema.parse(props);
    this.queue = parsed.queue;
    this.benchPicker = parsed.benchPicker;
    this.owner = new TaskOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/settings',
      { schema: { response: { 200: taskSettingsSchema } } },
      async (request) => ({
        defaultBenchId: await this.queue.defaultBench({
          ownerUserId: await this.owner.of(request),
        }),
      }),
    );

    app.put(
      '/api/tasks/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          body: taskSettingsSchema,
          response: { 200: taskSettingsSchema },
        },
      },
      async (request) => {
        const settings = await this.queue.setDefaultBench({
          ownerUserId: await this.owner.of(request),
          benchId: request.body.defaultBenchId,
        });
        return { defaultBenchId: settings.defaultBenchId };
      },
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
