import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  reviewSnoozeBodySchema,
  reviewSnoozeParamsSchema,
  reviewSnoozeResultSchema,
} from '#src/github-feed/contracts/review-snoozes.ts';
import { ReviewSnoozeSignInRequiredError } from '#src/github-feed/errors.ts';
import type { ReviewSnoozes } from '#src/github-feed/services/review-snoozes/review-snoozes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const snoozePath = '/integrations/github/review-requests/:pullRequestId/snooze';

/** Snoozes and unsnoozes the signed-in person's review requests. A snooze only affects their own feed, so the pull request id is not checked against stored records. */
export class ReviewSnoozeRoutes {
  private readonly snoozes: ReviewSnoozes;
  private readonly person: SignedInPerson;

  constructor(props: {
    snoozes: ReviewSnoozes;
    identity: Pick<Identity, 'session'>;
  }) {
    this.snoozes = props.snoozes;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    const response = { 200: reviewSnoozeResultSchema };

    app.put(
      snoozePath,
      {
        schema: {
          params: reviewSnoozeParamsSchema,
          body: reviewSnoozeBodySchema,
          response,
        },
      },
      async (request) =>
        this.snoozes.snooze({
          userId: await this.signedIn(request),
          pullRequestId: request.params.pullRequestId,
          headSha: request.body.headSha,
          until: new Date(request.body.until),
        }),
    );

    app.delete(
      snoozePath,
      { schema: { params: reviewSnoozeParamsSchema, response } },
      async (request) =>
        this.snoozes.unsnooze({
          userId: await this.signedIn(request),
          pullRequestId: request.params.pullRequestId,
        }),
    );
  }

  private async signedIn(
    request: Parameters<SignedInPerson['of']>[0],
  ): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ReviewSnoozeSignInRequiredError();
    }
    return userId;
  }
}
