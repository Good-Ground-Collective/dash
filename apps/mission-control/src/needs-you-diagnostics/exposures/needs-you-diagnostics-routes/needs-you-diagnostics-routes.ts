import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { needsYouDiagnosticsSchema } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';
import { NeedsYouDiagnosticsSignInRequiredError } from '#src/needs-you-diagnostics/errors.ts';
import type { NeedsYouDiagnosticsReport } from '#src/needs-you-diagnostics/services/needs-you-diagnostics-report/needs-you-diagnostics-report.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const needsYouDiagnosticsRoutesPropsSchema = z.object({
  report: z.custom<NeedsYouDiagnosticsReport>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** `GET /needs-you/diagnostics`: what Needs you considered for the signed-in person over the last 7 days, raised or not, and why. It only reads. */
export class NeedsYouDiagnosticsRoutes {
  private readonly report: NeedsYouDiagnosticsReport;
  private readonly person: SignedInPerson;

  constructor(input: z.input<typeof needsYouDiagnosticsRoutesPropsSchema>) {
    const props = needsYouDiagnosticsRoutesPropsSchema.parse(input);
    this.report = props.report;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/needs-you/diagnostics',
      { schema: { response: { 200: needsYouDiagnosticsSchema } } },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new NeedsYouDiagnosticsSignInRequiredError();
        }
        return this.report.report({ userId, now: new Date() });
      },
    );
  }
}
