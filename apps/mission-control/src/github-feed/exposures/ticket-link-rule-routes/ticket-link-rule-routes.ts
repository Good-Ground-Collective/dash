import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  ticketLinkConnectionParamsSchema,
  ticketLinkRuleDraftSchema,
  ticketLinkRuleParamsSchema,
  ticketLinkRulesSchema,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { TicketLinkRuleLists } from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-lists.ts';
import { TicketLinkSignInRequiredError } from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-list-errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const ticketLinksPath =
  '/integrations/github/connections/:connectionId/ticket-links';

/** List, add and remove the ticket link rules of one GitHub connection, for the person who made it. Anyone else gets the answer for a connection that does not exist. */
export class TicketLinkRuleRoutes {
  private readonly lists: TicketLinkRuleLists;
  private readonly person: SignedInPerson;

  constructor(props: {
    lists: TicketLinkRuleLists;
    identity: Pick<Identity, 'session'>;
  }) {
    this.lists = props.lists;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    const params = ticketLinkConnectionParamsSchema;
    const response = { 200: ticketLinkRulesSchema };

    app.get(
      ticketLinksPath,
      { schema: { params, response } },
      async (request) =>
        this.lists.read({
          userId: await this.signedIn(request),
          connectionId: request.params.connectionId,
        }),
    );

    app.post(
      ticketLinksPath,
      {
        config: RouteWrites.browser(),
        schema: {
          params,
          body: ticketLinkRuleDraftSchema,
          response: { 201: ticketLinkRulesSchema },
        },
      },
      async (request, reply) =>
        reply.code(201).send(
          await this.lists.add({
            userId: await this.signedIn(request),
            connectionId: request.params.connectionId,
            ...request.body,
          }),
        ),
    );

    app.delete(
      `${ticketLinksPath}/:ruleId`,
      {
        config: RouteWrites.browser(),
        schema: { params: ticketLinkRuleParamsSchema, response },
      },
      async (request) =>
        this.lists.remove({
          userId: await this.signedIn(request),
          connectionId: request.params.connectionId,
          ruleId: request.params.ruleId,
        }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new TicketLinkSignInRequiredError();
    }
    return userId;
  }
}
