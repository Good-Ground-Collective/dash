import type { FastifyRequest } from 'fastify';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { BenchCallers } from '#src/benches/services/bench-callers/bench-callers.ts';
import { benchTasksParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';

/** A bench and the workspace it belongs to. */
interface BenchPlace {
  benchId: string;
  workspaceId: string;
}

/** The bench a task route's key stands for. */
export class AuthorizedBench {
  /** The `:benchId` in the request's path, once the key is the key of the bench whose service account that is. Rejects with `BenchMismatchError` for another bench's key and for any agent key. */
  static idOf(props: {
    authentication: Pick<AgentAuthentication, 'caller'>;
    request: FastifyRequest;
  }): string {
    const caller = props.authentication.caller(props.request);
    const { benchId } = benchTasksParamsSchema.parse(props.request.params);
    BenchCallers.checkIsBenchAccount({ caller, benchId });
    return benchId;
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
