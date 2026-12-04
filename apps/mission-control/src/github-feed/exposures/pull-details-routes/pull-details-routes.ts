import type { IntegrationRegistry } from '@dash/integrations-core';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { pullDetailsSchema } from '#src/github-feed/contracts/pull-details/pull-details.ts';
import { PullRequestSignInRequiredError } from '#src/github-feed/errors.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import type { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import {
  CachedPullDetailsReader,
  type PullDetailsReader,
} from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const pullDetailsParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(100)
    .describe('GitHub’s node id of the pull request, as the feed reports it.'),
});

/** `GET /integrations/github/pulls/:id`: a pull request's conversation, reviewers, closing issues and the tickets it mentions, read from GitHub when asked for. */
export class PullDetailsRoutes {
  private readonly reader: PullDetailsReader;
  private readonly person: SignedInPerson;

  constructor(props: {
    reader: PullDetailsReader;
    identity: Pick<Identity, 'session'>;
  }) {
    this.reader = props.reader;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/integrations/github/pulls/:id',
      {
        schema: {
          params: pullDetailsParamsSchema,
          response: { 200: pullDetailsSchema },
        },
      },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new PullRequestSignInRequiredError();
        }
        return this.reader.read({ userId, id: request.params.id });
      },
    );
  }

  /** Reads through whatever the registry offers for GitHub. */
  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: PullDetailsRepository;
    ticketLinkRules: Pick<TicketLinkRuleRepository, 'listFor'>;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
    identity: Pick<Identity, 'session'>;
    cache: PullDetailsCache;
  }): PullDetailsRoutes {
    return new PullDetailsRoutes({
      reader: CachedPullDetailsReader.fromRegistry(props),
      identity: props.identity,
    });
  }
}
