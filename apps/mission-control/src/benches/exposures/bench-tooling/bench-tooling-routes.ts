import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { benchReportParamsSchema } from '#src/benches/contracts/bench-report.ts';
import { benchToolingSchema } from '#src/benches/contracts/bench-tooling.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { BenchToolingViews } from '#src/benches/services/bench-tooling/bench-tooling-views.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const benchToolingRoutesPropsSchema = z.object({
  views: z.custom<BenchToolingViews>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * For a signed-in member of a bench's workspace: `GET /api/benches/:benchId/tooling`, the bench daemon and
 * each tracked Claude Code plugin with the version installed, the latest published version and
 * whether the installed one is behind. A bench outside the active workspace answers 404.
 */
export class BenchToolingRoutes {
  private readonly views: BenchToolingViews;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof benchToolingRoutesPropsSchema>) {
    const parsed = benchToolingRoutesPropsSchema.parse(props);
    this.views = parsed.views;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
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
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new BenchesSignInRequiredError();
        }
        return this.views.view({
          workspaceId: member.workspaceId,
          benchId: request.params.benchId,
        });
      },
    );
  }
}
