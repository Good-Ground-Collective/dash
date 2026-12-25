import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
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
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const benchHarnessUpdatesRoutesPropsSchema = z.object({
  updates: z.custom<HarnessUpdates>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * For a signed-in member of a bench's workspace: `GET /api/benches/:benchId/harness-updates`, each harness the
 * bench reported against its latest release, and `POST` of `{ harnessId }` to the same path, which
 * asks the bench to update that harness and answers 201 with the pending update. Asking again
 * while one is unfinished answers that one. A bench outside the active workspace answers 404, and one
 * that was not paired with the harness update permission answers 403. Pressing Update needs no
 * fresh sign-in: approving updates at pairing is the permission.
 */
export class BenchHarnessUpdatesRoutes {
  private readonly updates: HarnessUpdates;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof benchHarnessUpdatesRoutesPropsSchema>) {
    const parsed = benchHarnessUpdatesRoutesPropsSchema.parse(props);
    this.updates = parsed.updates;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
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
          workspaceId: (await this.signedIn(request)).workspaceId,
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
        const member = await this.signedIn(request);
        const command = await this.updates.request({
          workspaceId: member.workspaceId,
          requestedByUserId: member.userId,
          benchId: request.params.benchId,
          harnessId: request.body.harnessId,
        });
        return reply.code(201).send(command);
      },
    );
  }

  private async signedIn(
    request: Parameters<SignedInMember['inActiveWorkspace']>[0],
  ): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new BenchesSignInRequiredError();
    }
    return member;
  }
}
