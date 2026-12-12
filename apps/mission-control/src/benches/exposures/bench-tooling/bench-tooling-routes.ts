import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { benchReportParamsSchema } from '#src/benches/contracts/bench-report.ts';
import { benchToolingSchema } from '#src/benches/contracts/bench-tooling.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { BenchToolingViews } from '#src/benches/services/bench-tooling/bench-tooling-views.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const benchToolingRoutesPropsSchema = z.object({
  views: z.custom<BenchToolingViews>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For the signed-in owner of a bench: `GET /api/benches/:benchId/tooling`, the bench daemon and
 * each tracked Claude Code plugin with the version installed, the latest published version and
 * whether the installed one is behind. A bench the person doesn't own answers 404.
 */
export class BenchToolingRoutes {
  private readonly views: BenchToolingViews;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof benchToolingRoutesPropsSchema>) {
    const parsed = benchToolingRoutesPropsSchema.parse(props);
    this.views = parsed.views;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/tooling',
      {
        schema: {
          params: benchReportParamsSchema,
          response: { 200: benchToolingSchema },
        },
      },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new BenchesSignInRequiredError();
        }
        return this.views.view({
          ownerUserId: userId,
          benchId: request.params.benchId,
        });
      },
    );
  }
}
