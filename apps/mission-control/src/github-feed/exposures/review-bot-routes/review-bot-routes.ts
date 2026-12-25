import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import {
  reviewBotConnectionParamsSchema,
  reviewBotListResultSchema,
  reviewBotListSchema,
} from '#src/github-feed/contracts/review-bot-login.ts';
import type { ReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const reviewBotsPath =
  '/integrations/github/connections/:connectionId/review-bots';

/** `GET` and `PUT` of the review bots on one GitHub connection, of the active workspace: every member reads them, and those who may manage connections replace them. A connection of another workspace gets the answer for one that does not exist. */
export class ReviewBotRoutes {
  private readonly lists: ReviewBotLists;
  private readonly access: ConnectionAccess;

  constructor(props: { lists: ReviewBotLists; access: ConnectionAccess }) {
    this.lists = props.lists;
    this.access = props.access;
  }

  register(app: ZodFastifyInstance): void {
    const response = { 200: reviewBotListResultSchema };
    const params = reviewBotConnectionParamsSchema;

    app.get(
      reviewBotsPath,
      { schema: { params, response } },
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.lists.read({
          workspaceId,
          connectionId: request.params.connectionId,
        });
      },
    );

    app.put(
      reviewBotsPath,
      {
        config: RouteWrites.browser(),
        schema: { params, body: reviewBotListSchema, response },
      },
      async (request) => {
        const { workspaceId } = await this.access.manager(request);
        return this.lists.replace({
          workspaceId,
          connectionId: request.params.connectionId,
          logins: request.body.logins,
        });
      },
    );
  }
}
