import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  reviewSnoozeBodySchema,
  reviewSnoozeParamsSchema,
  reviewSnoozeResultSchema,
} from '#src/github-feed/contracts/review-snoozes.ts';
import { ReviewSnoozeSignInRequiredError } from '#src/github-feed/errors.ts';
import type { ReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import {
  PublishingReviewSnoozes,
  type ReviewSnoozes,
} from '#src/github-feed/services/review-snoozes/review-snoozes.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  SignedInMember,
  type SignedInViewer,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const snoozePath = '/integrations/github/review-requests/:pullRequestId/snooze';

/** Snoozes and unsnoozes the signed-in person's review requests. A snooze only affects their own feed, so the pull request id is not checked against stored records. */
export class ReviewSnoozeRoutes {
  private readonly snoozes: ReviewSnoozes;
  private readonly members: SignedInMember;

  constructor(props: {
    snoozes: ReviewSnoozes;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.snoozes = props.snoozes;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    const response = { 200: reviewSnoozeResultSchema };

    app.put(
      snoozePath,
      {
        config: RouteWrites.browser(),
        schema: {
          params: reviewSnoozeParamsSchema,
          body: reviewSnoozeBodySchema,
          response,
        },
      },
      async (request) =>
        this.snoozes.snooze({
          ...(await this.signedIn(request)),
          pullRequestId: request.params.pullRequestId,
          headSha: request.body.headSha,
          until: new Date(request.body.until),
        }),
    );

    app.delete(
      snoozePath,
      {
        config: RouteWrites.browser(),
        schema: { params: reviewSnoozeParamsSchema, response },
      },
      async (request) =>
        this.snoozes.unsnooze({
          ...(await this.signedIn(request)),
          pullRequestId: request.params.pullRequestId,
        }),
    );
  }

  private async signedIn(
    request: Parameters<SignedInMember['viewerOf']>[0],
  ): Promise<SignedInViewer> {
    const viewer = await this.members.viewerOf(request);
    if (viewer === null) {
      throw new ReviewSnoozeSignInRequiredError();
    }
    return viewer;
  }

  /** Snoozes stored in `snoozes` and announced to the person's devices through `liveEvents`. */
  static publishing(props: {
    snoozes: ReviewSnoozeRepository;
    liveEvents: LiveEvents;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): ReviewSnoozeRoutes {
    return new ReviewSnoozeRoutes({
      snoozes: new PublishingReviewSnoozes({
        snoozes: props.snoozes,
        liveEvents: props.liveEvents,
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
