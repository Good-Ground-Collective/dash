import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { pullReviewStateSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-state.ts';
import { PullRequestSignInRequiredError } from '#src/github-feed/errors.ts';
import type { PullReviewStateReader } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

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
  private readonly person: SignedInPerson;

  constructor(props: {
    states: PullReviewStateReader;
    identity: Pick<Identity, 'session'>;
  }) {
    this.states = props.states;
    this.person = new SignedInPerson({ identity: props.identity });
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
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new PullRequestSignInRequiredError();
        }
        return this.states.read({ userId, id: request.params.id });
      },
    );
  }
}
