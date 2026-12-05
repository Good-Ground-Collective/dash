import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  benchCommandRecordSchema,
  benchHarnessMatrixSchema,
  requestHarnessUpdateSchema,
} from '#src/benches/contracts/bench-command.ts';
import { benchReportParamsSchema } from '#src/benches/contracts/bench-report.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { HarnessUpdates } from '#src/benches/services/harness-updates/harness-updates.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const benchHarnessUpdatesRoutesPropsSchema = z.object({
  updates: z.custom<HarnessUpdates>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For the signed-in owner of a bench: `GET /api/benches/:benchId/harness-updates`, each harness the
 * bench reported against its latest release, and `POST` of `{ harnessId }` to the same path, which
 * asks the bench to update that harness and answers 201 with the pending update. Asking again
 * while one is unfinished answers that one. A bench the person doesn't own answers 404, and one
 * that was not paired with the harness update permission answers 403. Pressing Update needs no
 * fresh sign-in: approving updates at pairing is the permission.
 */
export class BenchHarnessUpdatesRoutes {
  private readonly updates: HarnessUpdates;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof benchHarnessUpdatesRoutesPropsSchema>) {
    const parsed = benchHarnessUpdatesRoutesPropsSchema.parse(props);
    this.updates = parsed.updates;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/harness-updates',
      {
        schema: {
          params: benchReportParamsSchema,
          response: { 200: benchHarnessMatrixSchema },
        },
      },
      async (request) =>
        this.updates.matrix({
          ownerUserId: await this.signedIn(request),
          benchId: request.params.benchId,
        }),
    );

    app.post(
      '/api/benches/:benchId/harness-updates',
      {
        config: RouteWrites.browser(),
        schema: {
          params: benchReportParamsSchema,
          body: requestHarnessUpdateSchema,
          response: { 201: benchCommandRecordSchema },
        },
      },
      async (request, reply) => {
        const command = await this.updates.request({
          ownerUserId: await this.signedIn(request),
          benchId: request.params.benchId,
          harnessId: request.body.harnessId,
        });
        return reply.code(201).send(command);
      },
    );
  }

  private async signedIn(
    request: Parameters<SignedInPerson['of']>[0],
  ): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new BenchesSignInRequiredError();
    }
    return userId;
  }
}
