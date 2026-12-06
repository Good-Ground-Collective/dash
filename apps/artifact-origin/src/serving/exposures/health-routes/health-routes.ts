import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

const healthRoutesPropsSchema = z.object({
  build: z.object({
    version: z.string().nullable(),
    commit: z.string().nullable(),
  }),
});

/** `GET /healthz`, which the proxy probes. It answers without asking Mission Control or the bucket, so a dependency's outage never takes the service out of rotation. */
export class HealthRoutes {
  private readonly build: z.output<typeof healthRoutesPropsSchema>['build'];

  constructor(props: z.input<typeof healthRoutesPropsSchema>) {
    this.build = healthRoutesPropsSchema.parse(props).build;
  }

  register(app: FastifyInstance): void {
    app.get('/healthz', async () => ({ status: 'ok', ...this.build }));
  }
}
