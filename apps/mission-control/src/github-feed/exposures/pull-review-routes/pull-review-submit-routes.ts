import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  pullReviewBodySchema,
  pullReviewResultSchema,
} from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import {
  PullRequestRateLimitedError,
  PullRequestSignInRequiredError,
} from '#src/github-feed/errors.ts';
import { ReviewThrottledError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import type { PullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const pullReviewParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(100)
    .describe('GitHub’s node id of the pull request, as the feed reports it.'),
});

const defaultRetryAfterSeconds = 60;

/** `POST /integrations/github/pulls/:id/reviews`: posts the person's review of a pull request as them. A 429 carries `retry-after` in seconds. */
export class PullReviewSubmitRoutes {
  private readonly submissions: PullReviewSubmissions;
  private readonly members: SignedInMember;

  constructor(props: {
    submissions: PullReviewSubmissions;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.submissions = props.submissions;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/integrations/github/pulls/:id/reviews',
      {
        config: RouteWrites.browser(),
        schema: {
          params: pullReviewParamsSchema,
          body: pullReviewBodySchema,
          response: { 200: pullReviewResultSchema },
        },
      },
      async (request, reply) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new PullRequestSignInRequiredError();
        }

        try {
          return pullReviewResultSchema.parse(
            await this.submissions.submit({
              ...request.body,
              userId: member.userId,
              workspaceId: member.workspaceId,
              id: request.params.id,
            }),
          );
        } catch (error) {
          if (error instanceof Error) {
            const seconds = PullReviewSubmitRoutes.retryAfterSeconds(error);
            if (seconds !== null) {
              void reply.header('retry-after', String(seconds));
            }
          }
          throw error;
        }
      },
    );
  }

  private static retryAfterSeconds(error: Error): number | null {
    if (error instanceof ReviewThrottledError) {
      return error.retryAfterSeconds;
    }
    if (error instanceof PullRequestRateLimitedError) {
      return error.resetAt === null
        ? defaultRetryAfterSeconds
        : Math.max(1, Math.ceil((error.resetAt.getTime() - Date.now()) / 1000));
    }
    return null;
  }
}
