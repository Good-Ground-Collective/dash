import { z } from 'zod';

import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import {
  type AccountUnlink,
  RunStoppingAccountUnlink,
} from '#src/connections/services/account-unlink/account-unlink.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const githubLinkRoutesPropsSchema = z.object({
  unlinking: z.custom<AccountUnlink>(),
  access: z.custom<ConnectionAccess>(),
});

/**
 * `DELETE /api/connections/github/link`: unlinks the signed-in person's own GitHub account and
 * stops their runs with no agent, in every workspace. Answers 204, also when nothing was linked.
 * Any member may, since the link is theirs.
 */
export class GithubLinkRoutes {
  private readonly unlinking: AccountUnlink;
  private readonly access: ConnectionAccess;

  constructor(props: z.input<typeof githubLinkRoutesPropsSchema>) {
    const parsed = githubLinkRoutesPropsSchema.parse(props);
    this.unlinking = parsed.unlinking;
    this.access = parsed.access;
  }

  register(app: ZodFastifyInstance): void {
    app.delete(
      '/api/connections/github/link',
      { config: RouteWrites.browser() },
      async (request, reply) => {
        const { userId } = await this.access.reader(request);
        await this.unlinking.unlink({ userId });
        return reply.code(204).send();
      },
    );
  }

  /** The route for GitHub's connections; no other provider's link can be removed. */
  static offered(props: {
    owned: OwnedConnections;
    runs: () => UnlinkedAccountRuns;
    access: ConnectionAccess;
  }): GithubLinkRoutes[] {
    if (props.owned.provider !== 'github') {
      return [];
    }
    const unlinking = new RunStoppingAccountUnlink({
      connections: props.owned,
      runs: props.runs,
    });
    return [new GithubLinkRoutes({ unlinking, access: props.access })];
  }
}
