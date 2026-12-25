import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { pullReviewStateSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-state.ts';
import { PullRequestSignInRequiredError } from '#src/github-feed/errors.ts';
import type { PullReviewStateReader } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const pullReviewParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(100)
    .describe('GitHub’s node id of the pull request, as the feed reports it.'),
});

/** `GET /integrations/github/pulls/:id/review-state`: whether each review action will work on a pull request and the login it would post as. */
export class PullReviewRoutes {
  private readonly states: PullReviewStateReader;
  private readonly members: SignedInMember;

  constructor(props: {
    states: PullReviewStateReader;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.states = props.states;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/integrations/github/pulls/:id/review-state',
      {
        schema: {
          params: pullReviewParamsSchema,
          response: { 200: pullReviewStateSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new PullRequestSignInRequiredError();
        }
        return this.states.read({
          workspaceId: member.workspaceId,
          userId: member.userId,
          id: request.params.id,
        });
      },
    );
  }
}
