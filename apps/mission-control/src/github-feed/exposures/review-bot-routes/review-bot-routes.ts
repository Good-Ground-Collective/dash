import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  reviewBotConnectionParamsSchema,
  reviewBotListResultSchema,
  reviewBotListSchema,
} from '#src/github-feed/contracts/review-bot-login.ts';
import { ReviewBotSignInRequiredError } from '#src/github-feed/errors.ts';
import type { ReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const reviewBotsPath =
  '/integrations/github/connections/:connectionId/review-bots';

/** `GET` and `PUT` of the review bots on one GitHub connection, for the person who made it. Anyone else gets the answer for a connection that does not exist. */
export class ReviewBotRoutes {
  private readonly lists: ReviewBotLists;
  private readonly person: SignedInPerson;

  constructor(props: {
    lists: ReviewBotLists;
    identity: Pick<Identity, 'session'>;
  }) {
    this.lists = props.lists;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    const response = { 200: reviewBotListResultSchema };
    const params = reviewBotConnectionParamsSchema;

    app.get(reviewBotsPath, { schema: { params, response } }, async (request) =>
      this.lists.read({
        userId: await this.signedIn(request),
        connectionId: request.params.connectionId,
      }),
    );

    app.put(
      reviewBotsPath,
      {
        config: RouteWrites.browser(),
        schema: { params, body: reviewBotListSchema, response },
      },
      async (request) =>
        this.lists.replace({
          userId: await this.signedIn(request),
          connectionId: request.params.connectionId,
          logins: request.body.logins,
        }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ReviewBotSignInRequiredError();
    }
    return userId;
  }
}
