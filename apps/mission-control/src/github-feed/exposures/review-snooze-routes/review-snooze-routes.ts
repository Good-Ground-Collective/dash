import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  reviewSnoozeBodySchema,
  reviewSnoozeParamsSchema,
  reviewSnoozeResultSchema,
} from '#src/github-feed/contracts/review-snoozes.ts';
import {
  PullRequestUnknownError,
  ReviewSnoozeSignInRequiredError,
} from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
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
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const snoozePath = '/integrations/github/review-requests/:pullRequestId/snooze';

/** Snoozes and unsnoozes the signed-in person's review requests. A snooze is theirs alone, but both routes first check the connections of their active workspace reach the pull request, and answer 404 with nothing stored or removed when none does. */
export class ReviewSnoozeRoutes {
  private readonly snoozes: ReviewSnoozes;
  private readonly pullDetails: Pick<PullDetailsRepository, 'pullRequestFor'>;
  private readonly members: SignedInMember;

  constructor(props: {
    snoozes: ReviewSnoozes;
    pullDetails: Pick<PullDetailsRepository, 'pullRequestFor'>;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.snoozes = props.snoozes;
    this.pullDetails = props.pullDetails;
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
          ...(await this.holder({
            request,
            pullRequestId: request.params.pullRequestId,
          })),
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
          ...(await this.holder({
            request,
            pullRequestId: request.params.pullRequestId,
          })),
          pullRequestId: request.params.pullRequestId,
        }),
    );
  }

  /** The person asking, in the workspace whose connections reach the pull request. */
  private async holder(props: {
    request: Parameters<SignedInMember['inActiveWorkspace']>[0];
    pullRequestId: string;
  }): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    const member = await this.members.inActiveWorkspace(props.request);
    if (member === null) {
      throw new ReviewSnoozeSignInRequiredError();
    }

    const { userId, workspaceId } = member;
    const target = await this.pullDetails.pullRequestFor({
      workspaceId,
      userId,
      nodeId: props.pullRequestId,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.pullRequestId });
    }
    return { userId, workspaceId };
  }

  /** Snoozes stored in `snoozes` and announced to the person's devices through `liveEvents`. */
  static publishing(props: {
    snoozes: ReviewSnoozeRepository;
    pullDetails: Pick<PullDetailsRepository, 'pullRequestFor'>;
    liveEvents: LiveEvents;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): ReviewSnoozeRoutes {
    return new ReviewSnoozeRoutes({
      snoozes: new PublishingReviewSnoozes({
        snoozes: props.snoozes,
        liveEvents: props.liveEvents,
      }),
      pullDetails: props.pullDetails,
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
