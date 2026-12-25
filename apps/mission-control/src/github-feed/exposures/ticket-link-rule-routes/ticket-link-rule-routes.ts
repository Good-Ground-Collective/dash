import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import {
  ticketLinkConnectionParamsSchema,
  ticketLinkRuleDraftSchema,
  ticketLinkRuleParamsSchema,
  ticketLinkRulesSchema,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { TicketLinkRuleLists } from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-lists.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const ticketLinksPath =
  '/integrations/github/connections/:connectionId/ticket-links';

/** List, add and remove the ticket link rules of one GitHub connection, of the active workspace: every member reads them, and those who may manage connections change them. A connection of another workspace gets the answer for one that does not exist. */
export class TicketLinkRuleRoutes {
  private readonly lists: TicketLinkRuleLists;
  private readonly access: ConnectionAccess;

  constructor(props: { lists: TicketLinkRuleLists; access: ConnectionAccess }) {
    this.lists = props.lists;
    this.access = props.access;
  }

  register(app: ZodFastifyInstance): void {
    const params = ticketLinkConnectionParamsSchema;
    const response = { 200: ticketLinkRulesSchema };

    app.get(
      ticketLinksPath,
      { schema: { params, response } },
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.lists.read({
          workspaceId,
          connectionId: request.params.connectionId,
        });
      },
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
      async (request, reply) => {
        const { workspaceId } = await this.access.manager(request);
        return reply.code(201).send(
          await this.lists.add({
            workspaceId,
            connectionId: request.params.connectionId,
            ...request.body,
          }),
        );
      },
    );

    app.delete(
      `${ticketLinksPath}/:ruleId`,
      {
        config: RouteWrites.browser(),
        schema: { params: ticketLinkRuleParamsSchema, response },
      },
      async (request) => {
        const { workspaceId } = await this.access.manager(request);
        return this.lists.remove({
          workspaceId,
          connectionId: request.params.connectionId,
          ruleId: request.params.ruleId,
        });
      },
    );
  }
}
