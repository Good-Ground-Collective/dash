import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  benchTaskLeaseBodySchema,
  benchTaskParamsSchema,
  benchTaskRunCredentialsSchema,
} from '#src/tasks/contracts/bench-task-routes.ts';
import { AuthorizedBench } from '#src/tasks/exposures/bench-task-routes/authorized-bench.ts';
import type { RunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';

const benchTaskCredentialRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  release: z.custom<RunCredentialRelease>(),
});

/**
 * `POST /api/benches/:benchId/tasks/:taskId/run-credentials`, for the key of the bench that holds
 * the task with `bench:tasks`: it answers the Claude token chosen at the claim, whether the run is
 * restricted, and for an agent's task its GitHub installation token, persona and plugins, or for a
 * task with no agent its starter's GitHub user token. A mission or preparation chat on a Jira
 * objective also gets `jira`: a login and the tracker settings, or why there is none. It is a POST
 * so the claim id stays out of URLs, and the answer is never cached. The bench calls it again to
 * refresh the tokens.
 */
export class BenchTaskCredentialRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly release: RunCredentialRelease;

  constructor(props: z.input<typeof benchTaskCredentialRoutesPropsSchema>) {
    const parsed = benchTaskCredentialRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.release = parsed.release;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/run-credentials',
      {
        config: RouteWrites.machine(
          'A bench daemon fetches the credentials of a run it holds with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchTaskLeaseBodySchema,
          response: { 200: benchTaskRunCredentialsSchema },
        },
      },
      async (request, reply) => {
        const credential = await this.release.issue({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId: request.body.claimId,
        });
        return reply
          .header('cache-control', 'private, no-store')
          .send(credential);
      },
    );
  }
}
