import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';

/** Who a task runs as, `null` for its owner, and the bench it goes to. */
export interface TaskRoute {
  agentId: string | null;
  bench: ServicePrincipal;
}
