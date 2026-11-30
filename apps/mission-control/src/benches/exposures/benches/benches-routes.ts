import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  benchMetricSeriesSchema,
  benchMetricsQuerySchema,
} from '#src/benches/contracts/bench-metrics.ts';
import { benchReportParamsSchema } from '#src/benches/contracts/bench-report.ts';
import { benchStatesSchema } from '#src/benches/contracts/bench-state.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { BenchMetricHistory } from '#src/benches/services/bench-metric-history/bench-metric-history.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const benchesRoutesPropsSchema = z.object({
  states: z.custom<Pick<BenchStateRepository, 'list'>>(),
  history: z.custom<BenchMetricHistory>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** `GET /api/benches`, the benches with what each last reported, and `GET /api/benches/:benchId/metrics?from&to`, one bench's measurements over a range, for a signed-in person. */
export class BenchesRoutes {
  private readonly states: Pick<BenchStateRepository, 'list'>;
  private readonly history: BenchMetricHistory;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof benchesRoutesPropsSchema>) {
    const parsed = benchesRoutesPropsSchema.parse(props);
    this.states = parsed.states;
    this.history = parsed.history;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches',
      { schema: { response: { 200: benchStatesSchema } } },
      async (request) => {
        if ((await this.person.of(request)) === null) {
          throw new BenchesSignInRequiredError();
        }
        return { benches: await this.states.list() };
      },
    );

    app.get(
      '/api/benches/:benchId/metrics',
      {
        schema: {
          params: benchReportParamsSchema,
          querystring: benchMetricsQuerySchema,
          response: { 200: benchMetricSeriesSchema },
        },
      },
      async (request) => {
        if ((await this.person.of(request)) === null) {
          throw new BenchesSignInRequiredError();
        }
        return this.history.between({
          benchId: request.params.benchId,
          from: new Date(request.query.from),
          to: new Date(request.query.to),
        });
      },
    );
  }
}
