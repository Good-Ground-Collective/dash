import type { FastifyRequest } from 'fastify';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { BenchCallers } from '#src/benches/services/bench-callers/bench-callers.ts';
import { benchTasksParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';

/** The bench a task route's key stands for. */
export class AuthorizedBench {
  /** The service account id of the bench that `:benchId` in the request's path names, by that id or by the bench id it was paired with, once the key is that bench's. Rejects with `BenchMismatchError` for another bench's key and for any agent key. */
  static idOf(props: {
    authentication: Pick<AgentAuthentication, 'caller'>;
    request: FastifyRequest;
  }): string {
    const caller = props.authentication.caller(props.request);
    const { benchId } = benchTasksParamsSchema.parse(props.request.params);
    return BenchCallers.accountIdOf({ caller, named: benchId });
  }

  /** As `idOf`, with the workspace the bench belongs to. */
  static of(props: {
    authentication: Pick<AgentAuthentication, 'caller'>;
    request: FastifyRequest;
  }): BenchPlace {
    return {
      benchId: AuthorizedBench.idOf(props),
      workspaceId: props.authentication.caller(props.request).workspaceId,
    };
  }
}
